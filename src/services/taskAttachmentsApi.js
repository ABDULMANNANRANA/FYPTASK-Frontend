import AsyncStorage from '@react-native-async-storage/async-storage';
import { pick, keepLocalCopy, errorCodes, isErrorWithCode } from '@react-native-documents/picker';
import { fetch as blobFetch, config as blobConfig, fs as blobFs, open as blobOpen } from 'react-native-blob-util';

import { BASE_URL } from '../config/api';
import { apiClient } from '../utils/apiClient';

// ============================================================
// TASK ATTACHMENTS API
// ------------------------------------------------------------
// Images and PDFs on personal tasks and group tasks.
// Backend: Controllers/TaskAttachmentsController.cs
//
//   GET    /TaskAttachments/task/{taskId}        list
//   POST   /TaskAttachments/upload               multipart: TaskId + File
//   GET    /TaskAttachments/{id}/view            inline bytes
//   GET    /TaskAttachments/{id}/download        attachment bytes
//   DELETE /TaskAttachments/{id}                 uploader only
//
// The list and delete calls go through the app's existing
// apiClient (same JWT header, same 401 handling). Upload and
// download use react-native-blob-util because those two need
// the file to stream natively instead of being loaded into JS
// as base64 — a 10 MB PDF through fetch()/FormData would sit
// in memory twice.
//
// Permission rules are enforced by the server. This file only
// mirrors them so the UI can hide actions that would fail:
//   * `canDelete` comes from the API per attachment
//   * the server re-checks ownership on every DELETE
// ============================================================

// Must match Services/TaskAttachmentStorage.cs (MaxFileSizeBytes).
export const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;

// The extensions the server accepts (checked again from the bytes there).
const ALLOWED_EXTENSIONS = ['pdf', 'jpg', 'jpeg', 'png', 'webp'];

// Content type sent with the multipart part. The server detects the real
// type from the file's own bytes and ignores this — it is only here so the
// request looks like every other multipart upload on the wire.
const MIME_BY_EXTENSION = {
  pdf: 'application/pdf',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
};

export const MESSAGES = {
  unsupportedType: 'Unsupported file type. Please select an image or PDF.',
  tooLarge: 'File size exceeds the maximum limit of 10 MB.',
  invalidFile: 'Please select a valid file.',
  uploadFailed: 'File upload failed. Please try again.',
  sessionExpired: 'Session expired. Please login again.',
};

// ============================================================
// HELPERS
// ============================================================

/** "FYP_Proposal.pdf" -> "pdf" (lower-case, no dot). "" when there is none. */
export const extensionOf = name => {
  const value = String(name || '').trim();
  const dot = value.lastIndexOf('.');
  if (dot < 0 || dot === value.length - 1) {
    return '';
  }
  return value.slice(dot + 1).toLowerCase();
};

export const isSupportedExtension = extension =>
  ALLOWED_EXTENSIONS.includes(String(extension || '').toLowerCase());

/** 850 -> "850 B", 2437120 -> "2.3 MB" */
export const formatFileSize = bytes => {
  const size = Number(bytes);

  if (!Number.isFinite(size) || size <= 0) {
    return '0 KB';
  }

  if (size < 1024) {
    return `${size} B`;
  }

  if (size < 1024 * 1024) {
    return `${(size / 1024).toFixed(size < 10 * 1024 ? 1 : 0)} KB`;
  }

  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
};

const errorWith = (message, extra = {}) => {
  const error = new Error(message);
  Object.assign(error, extra);
  return error;
};

/** Picked names can contain slashes; only the last segment is ever shown. */
const safeDisplayName = name => {
  const value = String(name || '').trim();
  const lastSlash = Math.max(value.lastIndexOf('/'), value.lastIndexOf('\\'));
  const base = (lastSlash >= 0 ? value.slice(lastSlash + 1) : value).trim();
  return base || 'attachment';
};

/** A file:// URL or a bare path both work with blob-util's {file: ...}. */
const toBlobPath = uri => String(uri || '').replace(/^file:\/\//i, '');

const tokenOrThrow = async () => {
  const token = await AsyncStorage.getItem('token');

  if (!token) {
    throw errorWith(MESSAGES.sessionExpired, { isSessionExpired: true });
  }

  return token;
};

// ============================================================
// PICK + VALIDATE (frontend half of the rules)
// ============================================================

/**
 * Opens the device picker for PDFs and images, copies the selection into
 * the app's cache (so the upload path is a real file on both platforms),
 * and validates it BEFORE anything is sent to the server.
 *
 * Resolves:
 *   null            the user cancelled — not an error
 *   { uri, name, size, extension, mimeType }
 *
 * Rejects with a user-facing message for an unsupported type or an
 * oversized file; those never reach the upload call.
 */
export const pickAttachmentFile = async () => {
  let picked;

  try {
    // types.pdf + types.images keeps obviously-wrong files out of reach;
    // the extension check below catches the rest (gif, bmp, svg, heic...).
    const results = await pick({
      type: ['application/pdf', 'image/*'],
      allowMultiSelection: false,
      mode: 'import',
    });
    picked = Array.isArray(results) ? results[0] : results;
  } catch (error) {
    if (isErrorWithCode(error) && error.code === errorCodes.OPERATION_CANCELED) {
      return null;
    }
    throw errorWith(MESSAGES.invalidFile);
  }

  if (!picked?.uri) {
    return null;
  }

  const name = safeDisplayName(picked.name);
  const extension = extensionOf(name);

  if (!extension || !isSupportedExtension(extension)) {
    throw errorWith(MESSAGES.unsupportedType);
  }

  // Copy into the app's cache. On Android this turns the content:// uri
  // into a real file blob-util can stream; on iOS it stops the system
  // deleting the temporary file mid-upload. If the copy fails we still
  // try with the original uri rather than giving up.
  let uri = picked.uri;

  try {
    const [copy] = await keepLocalCopy({
      files: [{ uri: picked.uri, fileName: name }],
      destination: 'cachesDirectory',
    });

    if (copy?.status === 'success' && copy.localUri) {
      uri = copy.localUri;
    }
  } catch (copyError) {
    console.log('Attachment Local Copy Error:', copyError);
  }

  // Size: the picker usually reports it; when it does not (some Android
  // providers), measure the local copy instead.
  let size = Number(picked.size) || 0;

  if (!size) {
    try {
      const stat = await blobFs.stat(toBlobPath(uri));
      size = Number(stat?.size) || 0;
    } catch (statError) {
      console.log('Attachment Stat Error:', statError);
    }
  }

  if (!size) {
    throw errorWith(MESSAGES.invalidFile);
  }

  if (size > MAX_ATTACHMENT_BYTES) {
    throw errorWith(MESSAGES.tooLarge, { isTooLarge: true });
  }

  return {
    uri,
    name,
    size,
    extension,
    mimeType: MIME_BY_EXTENSION[extension] || 'application/octet-stream',
  };
};

// ============================================================
// LIST / UPLOAD / DELETE / DOWNLOAD
// ============================================================

/**
 * GET /TaskAttachments/task/{taskId}
 * Returns the API envelope: { success, message, data: [attachment] }.
 * Throws the apiClient error on 401/403/404/network failure.
 */
export const listAttachments = async taskId => {
  const data = await apiClient(`/TaskAttachments/task/${encodeURIComponent(taskId)}`, {
    method: 'GET',
    headers: { Accept: 'application/json' },
  });

  return {
    success: Boolean(data?.success),
    message: data?.message || '',
    data: Array.isArray(data?.data) ? data.data : [],
  };
};

/**
 * POST /TaskAttachments/upload  (multipart/form-data: TaskId + File)
 * Returns the created attachment. Calls onProgress(0..1) while sending.
 */
export const uploadAttachment = async (taskId, file, onProgress) => {
  const name = safeDisplayName(file?.name);
  const extension = extensionOf(name);

  // Belt and braces: the picker already validated, but this function is
  // also the public entry point for any future caller. Validated before
  // the token check so a bad file always reports the file problem.
  if (!file?.uri || !isSupportedExtension(extension)) {
    throw errorWith(MESSAGES.unsupportedType);
  }

  if (Number(file.size) > MAX_ATTACHMENT_BYTES) {
    throw errorWith(MESSAGES.tooLarge);
  }

  const token = await tokenOrThrow();

  let response;

  try {
    const request = blobFetch(
      'POST',
      `${BASE_URL}/TaskAttachments/upload`,
      {
        Authorization: `Bearer ${token}`,
        Accept: 'application/json',
        // blob-util fills in the multipart boundary itself.
        'Content-Type': 'multipart/form-data',
      },
      [
        { name: 'TaskId', data: String(taskId) },
        {
          name: 'File',
          filename: name,
          type: MIME_BY_EXTENSION[extension] || 'application/octet-stream',
          data: { file: toBlobPath(file.uri) },
        },
      ],
    );

    if (typeof onProgress === 'function') {
      request.uploadProgress((sent, total) => {
        if (total > 0) {
          onProgress(Math.min(1, sent / total));
        }
      });
    }

    response = await request;
  } catch (networkError) {
    console.log('Attachment Upload Network Error:', networkError);
    throw errorWith(MESSAGES.uploadFailed);
  }

  let body = null;

  try {
    body = await response.json();
  } catch (parseError) {
    body = null;
  }

  if (response.status === 401) {
    await AsyncStorage.removeItem('token');
    throw errorWith(MESSAGES.sessionExpired, { isSessionExpired: true });
  }

  if (!response.ok || !body?.success) {
    // Prefer the server's own wording (e.g. "File size exceeds...").
    const message = body?.message || MESSAGES.uploadFailed;
    throw errorWith(message, { status: response.status });
  }

  return body.data;
};

/** DELETE /TaskAttachments/{attachmentId} — server allows only the uploader. */
export const deleteAttachment = async attachmentId => {
  const data = await apiClient(`/TaskAttachments/${encodeURIComponent(attachmentId)}`, {
    method: 'DELETE',
    headers: { Accept: 'application/json' },
  });

  return { success: Boolean(data?.success), message: data?.message || '' };
};

const cacheFolder = () => `${blobFs.dirs.CacheDir}/task-attachments`;

/**
 * Downloads one attachment into the app cache with the JWT attached.
 * Resolves the local file path. The bytes never pass through JS.
 */
export const downloadAttachmentToCache = async attachment => {
  const token = await tokenOrThrow();
  const id = attachment?.id;

  if (!id) {
    throw errorWith(MESSAGES.invalidFile);
  }

  const folder = cacheFolder();

  try {
    await blobFs.mkdir(folder);
  } catch (mkdirError) {
    // Already exists — that is the normal case after the first download.
  }

  const extension = attachment?.fileExtension || extensionOf(attachment?.originalFileName) || 'bin';
  const path = `${folder}/${id}-${Date.now()}.${extension}`;

  let response;

  try {
    response = await blobConfig({ path }).fetch(
      'GET',
      `${BASE_URL}/TaskAttachments/${encodeURIComponent(id)}/download`,
      { Authorization: `Bearer ${token}` },
    );
  } catch (networkError) {
    console.log('Attachment Download Network Error:', networkError);
    throw errorWith('Could not download the file. Check your connection.');
  }

  if (!response.ok) {
    // With a `path` configured the error body is written to the file.
    let serverMessage = '';

    try {
      serverMessage = (await response.text()) || '';
      if (!serverMessage) {
        serverMessage = await blobFs.readFile(path, 'utf8');
      }
    } catch (readError) {
      serverMessage = '';
    }

    let parsed = null;

    try {
      parsed = serverMessage ? JSON.parse(serverMessage) : null;
    } catch (parseError) {
      parsed = null;
    }

    // Never leave the error page lying around looking like a document.
    try {
      await blobFs.unlink(path);
    } catch (unlinkError) {
      // nothing to clean up
    }

    if (response.status === 401) {
      await AsyncStorage.removeItem('token');
      throw errorWith(MESSAGES.sessionExpired, { isSessionExpired: true });
    }

    throw errorWith(parsed?.message || 'Could not download the file.', {
      status: response.status,
    });
  }

  return response.path() || path;
};

/** Hand a downloaded file to the OS (PDF viewer, gallery, ...). */
export const openLocalFile = async (path, mimeType) => {
  try {
    await blobOpen.file(path, mimeType ? { mime: mimeType } : undefined);
  } catch (openError) {
    console.log('Attachment Open Error:', openError);
    throw errorWith(
      openError?.code === 'ENOAPP'
        ? 'No app is installed that can open this file.'
        : 'Could not open the file.',
    );
  }
};

/** URL for an in-app <Image source={{ uri, headers }}> preview. */
export const attachmentViewUrl = attachment =>
  attachment?.viewUrl
    ? `${BASE_URL}${attachment.viewUrl}`
    : `${BASE_URL}/TaskAttachments/${encodeURIComponent(attachment?.id)}/view`;

/** Authorization header for that <Image>. */
export const attachmentAuthHeaders = async () => {
  const token = await AsyncStorage.getItem('token');
  return token ? { Authorization: `Bearer ${token}` } : {};
};
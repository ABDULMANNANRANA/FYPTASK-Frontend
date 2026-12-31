import { formatPktDate, parseInstant } from '../../utils/appTime';
import React, { useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Linking,
  Platform,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Icon from '@react-native-vector-icons/ionicons';

import { useTheme } from '../../context/ThemeContext';
import { apiClient } from '../../utils/apiClient';
import { useVipUserIds } from '../../hooks/useVipUserIds';
import VipBadge from '../../components/VipBadge';

/**
 * WhatsApp-style profile screen.
 *
 * Opened with one of these route param shapes:
 *   Contact: { contact: { id, name, phone, contactUserId, addedAt } }
 *   Member:  { member: { id, name, phone, role, isRegistered }, groupId, groupName }
 *
 * The header pencil switches the screen into edit mode. Saving calls:
 *   PUT /api/User/contacts/{id}                  (personal contact)
 *   PUT /api/Managment/group/{groupId}/members/{id} (group member)
 *
 * Registered app accounts keep ownership of their phone number, so only the
 * local name/alias can be changed for them. External/legacy entries may also
 * have their phone number corrected.
 */
const ContactProfileScreen = ({ navigation, route }) => {
  const { theme, isDark } = useTheme();

  const contact = route?.params?.contact || null;
  const member = route?.params?.member || null;
  const groupId = route?.params?.groupId;
  const groupName = route?.params?.groupName || '';

  const isMember = !!member;
  const source = isMember ? member : contact;
  const { vipUserIds } = useVipUserIds();
  const sourceUserId = isMember ? source?.userId : source?.contactUserId;
  const isVip = !!sourceUserId && vipUserIds.has(sourceUserId);

  const isRegistered = isMember
    ? !!source?.isRegistered
    : !!source?.contactUserId;
  const phoneEditable = !isRegistered;
  // Temporary (guest) members are external/registered AND temporary —
  // the temporary half must stay visible here, like the Guest chip on
  // the members list card.
  const isTemporaryMember = isMember && !!source?.isTemporary;

  const [name, setName] = useState(source?.name || '');
  const [phone, setPhone] = useState(source?.phone || '');
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [error, setError] = useState('');

  const text = theme.text || '#0F172A';
  const muted = theme.subText || (isDark ? '#94A3B8' : '#64748B');
  const surface = theme.card || (isDark ? '#2C2C2C' : '#FFFFFF');
  const border = theme.border || (isDark ? '#334155' : '#DCE5E8');
  const screenBg = theme.bg || (isDark ? '#1E1E1E' : '#F5F9F9');
  const inputBg = isDark ? '#1E1E1E' : '#FFFFFF';
  const primary = isDark ? '#2DD4BF' : '#099D9F';

  const title = isMember ? 'Member info' : 'Contact info';
  const typeLabel = isMember
    ? (isTemporaryMember
        ? (isRegistered ? 'Temporary guest' : 'Temporary guest · External')
        : (isRegistered ? 'Registered app user' : 'External member'))
    : (isRegistered ? 'Registered app user' : 'Saved contact');

  if (!source) {
    return (
      <SafeAreaView style={[styles.screen, { backgroundColor: screenBg }]}>
        <StatusBar barStyle={isDark ? 'light-content' : 'dark-content'} backgroundColor={screenBg} />
        <View style={[styles.header, { borderBottomColor: border }]}>
          <TouchableOpacity
            accessibilityLabel="Go back"
            onPress={() => navigation.goBack()}
            style={styles.headerButton}
          >
            <Icon name="arrow-back" size={24} color={text} />
          </TouchableOpacity>
          <Text style={[styles.headerTitle, { color: text }]}>Profile</Text>
          <View style={styles.headerButton} />
        </View>
        <View style={styles.missing}>
          <Icon name="person-circle-outline" size={64} color={muted} />
          <Text style={[styles.missingText, { color: muted }]}>
            This profile is no longer available.
          </Text>
          <TouchableOpacity onPress={() => navigation.goBack()}>
            <Text style={[styles.missingAction, { color: primary }]}>Go back</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  const startEditing = () => {
    setError('');
    setEditing(true);
  };

  const cancelEditing = () => {
    setName(source?.name || '');
    setPhone(source?.phone || '');
    setError('');
    setEditing(false);
  };

  const save = async () => {
    if (saving) return;

    const nextName = name.trim();
    const nextPhone = phone.trim();

    if (!nextName) {
      setError('Name is required.');
      return;
    }

    if (phoneEditable) {
      const digits = nextPhone.replace(/\D/g, '');
      if (digits.length < 7 || digits.length > 20) {
        setError('Enter a valid phone number (7 to 20 digits).');
        return;
      }
    }

    setSaving(true);
    setError('');

    try {
      const payload = {
        name: nextName,
        ...(phoneEditable ? { phone: nextPhone } : {}),
      };

      const result = isMember
        ? await apiClient(`/Managment/group/${groupId}/members/${source.id}`, {
            method: 'PUT',
            body: JSON.stringify(payload),
          })
        : await apiClient(`/User/contacts/${source.id}`, {
            method: 'PUT',
            body: JSON.stringify(payload),
          });

      const updatedName = result?.data?.name ?? nextName;
      const updatedPhone = result?.data?.phone ?? (phoneEditable ? nextPhone : phone);

      setName(updatedName);
      setPhone(updatedPhone);
      setEditing(false);
    } catch (failure) {
      setError(failure?.message || 'Could not save changes. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  const call = () => {
    const number = String(phone || '').trim();
    if (!number) return;

    Linking.openURL(`tel:${number}`).catch(() => {
      Alert.alert('Unable to call', 'This device cannot place phone calls.');
    });
  };

  // Member info only: remove this member from the group. Same member
  // route the edit (PUT) above already uses, with DELETE.
  const removeMember = () => {
    if (removing) return;

    Alert.alert(
      'Remove member?',
      `${name || 'This member'} will be removed from ${groupName || 'this group'}. This cannot be undone.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Remove',
          style: 'destructive',
          onPress: async () => {
            setRemoving(true);
            try {
              // Temporary guests go through their own existing endpoint;
              // permanent members through the group member route above.
              const endpoint = source?.isTemporary
                ? `/Managment/${groupId}/members/temporary/${source.id}`
                : `/Managment/group/${groupId}/members/${source.id}`;
              await apiClient(endpoint, { method: 'DELETE' });
              Alert.alert(
                'Member removed',
                `${name || 'Member'} has been removed from ${groupName || 'the group'}.`,
                [{ text: 'OK', onPress: () => navigation.goBack() }]
              );
            } catch (failure) {
              Alert.alert('Error', failure?.message || 'Could not remove the member.');
            } finally {
              setRemoving(false);
            }
          },
        },
      ]
    );
  };

  const initial = String(name || '?').trim().charAt(0).toUpperCase() || '?';

  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: screenBg }]}>
      <StatusBar barStyle={isDark ? 'light-content' : 'dark-content'} backgroundColor={screenBg} />

      <View style={[styles.header, { borderBottomColor: border }]}>
        <TouchableOpacity
          accessibilityLabel="Go back"
          onPress={() => (editing ? cancelEditing() : navigation.goBack())}
          style={styles.headerButton}
        >
          <Icon name="arrow-back" size={24} color={text} />
        </TouchableOpacity>

        <Text numberOfLines={1} style={[styles.headerTitle, { color: text }]}>
          {editing ? 'Edit profile' : title}
        </Text>

        {editing ? (
          <TouchableOpacity
            accessibilityLabel="Cancel editing"
            onPress={cancelEditing}
            disabled={saving}
            style={styles.headerButton}
          >
            <Text style={[styles.headerAction, { color: muted }]}>Cancel</Text>
          </TouchableOpacity>
        ) : (
          <TouchableOpacity
            testID="edit-profile"
            accessibilityRole="button"
            accessibilityLabel="Edit profile"
            onPress={startEditing}
            style={styles.headerButton}
          >
            <Icon name="create-outline" size={23} color={primary} />
          </TouchableOpacity>
        )}
      </View>

      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <View style={[styles.hero, { backgroundColor: surface, borderColor: border }]}>
            <View style={[styles.avatar, { backgroundColor: isDark ? '#164E4D' : '#D7F1F0' }]}>
              <Text style={[styles.avatarText, { color: primary }]}>{initial}</Text>
            </View>

            {!editing ? (
              <>
                <View style={styles.nameRow}>
                  <Text style={[styles.name, { color: text }]}>{name || 'Unnamed'}</Text>
                  <VipBadge visible={isVip} />
                </View>
                <Text style={[styles.subtitle, { color: muted }]}>
                  {phone || 'No phone number'}
                </Text>
                <View
                  style={[
                    styles.badge,
                    { backgroundColor: isDark ? '#123D36' : '#D7F1F0' },
                  ]}
                >
                  <Text style={[styles.badgeText, { color: primary }]}>{typeLabel}</Text>
                </View>
              </>
            ) : (
              <Text style={[styles.editingHint, { color: muted }]}>
                Update the {phoneEditable ? 'name and phone number' : 'name'} below.
              </Text>
            )}
          </View>

          {!editing && phoneEditable && !!phone ? (
            <View style={styles.quickActions}>
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel={`Call ${name}`}
                onPress={call}
                style={styles.quickAction}
              >
                <View style={[styles.quickIcon, { backgroundColor: surface, borderColor: border }]}>
                  <Icon name="call-outline" size={22} color={primary} />
                </View>
                <Text style={[styles.quickLabel, { color: muted }]}>Call</Text>
              </TouchableOpacity>
            </View>
          ) : null}

          {!editing ? (
            <View style={[styles.card, { backgroundColor: surface, borderColor: border }]}>
              <Text style={[styles.sectionTitle, { color: primary }]}>DETAILS</Text>

              <InfoRow
                icon="call-outline"
                label="Phone"
                value={phone || 'Not provided'}
                text={text}
                muted={muted}
                border={border}
              />
              <InfoRow
                icon="person-outline"
                label="Type"
                value={typeLabel}
                text={text}
                muted={muted}
                border={border}
              />
              {isMember ? (
                <>
                  <InfoRow
                    icon="people-outline"
                    label="Group"
                    value={groupName || '—'}
                    text={text}
                    muted={muted}
                    border={border}
                  />
                  <InfoRow
                    icon="shield-checkmark-outline"
                    label="Role"
                    value={source?.role || 'Member'}
                    text={text}
                    muted={muted}
                    border={border}
                    last={!isTemporaryMember}
                  />
                  {isTemporaryMember ? (
                    <InfoRow
                      icon="time-outline"
                      label="Expires"
                      value={formatDate(source?.expiresAtUtc)}
                      text={text}
                      muted={muted}
                      border={border}
                      last
                    />
                  ) : null}
                </>
              ) : (
                <InfoRow
                  icon="calendar-outline"
                  label="Added"
                  value={formatDate(source?.addedAt)}
                  text={text}
                  muted={muted}
                  border={border}
                  last
                />
              )}
            </View>
          ) : (
            <View style={[styles.card, { backgroundColor: surface, borderColor: border }]}>
              <Text style={[styles.sectionTitle, { color: primary }]}>EDIT DETAILS</Text>

              <Text style={[styles.label, { color: muted }]}>NAME</Text>
              <TextInput
                testID="profile-name"
                accessibilityLabel="Name"
                value={name}
                onChangeText={setName}
                placeholder="Enter name"
                placeholderTextColor={muted}
                maxLength={150}
                editable={!saving}
                style={[styles.input, { color: text, borderColor: border, backgroundColor: inputBg }]}
              />

              <Text style={[styles.label, { color: muted }]}>PHONE NUMBER</Text>
              <TextInput
                testID="profile-phone"
                accessibilityLabel="Phone number"
                value={phone}
                onChangeText={setPhone}
                placeholder={phoneEditable ? 'Phone number' : 'Managed by the registered account'}
                placeholderTextColor={muted}
                keyboardType="phone-pad"
                maxLength={20}
                editable={!saving && phoneEditable}
                style={[
                  styles.input,
                  {
                    color: phoneEditable ? text : muted,
                    borderColor: border,
                    backgroundColor: inputBg,
                    opacity: phoneEditable ? 1 : 0.7,
                  },
                ]}
              />

              {!phoneEditable ? (
                <Text style={[styles.hint, { color: muted }]}>
                  This person uses the app with their own account. Their phone number
                  comes from that account and cannot be changed here. The name you
                  save is only visible to you.
                </Text>
              ) : null}

              {error ? (
                <Text accessibilityRole="alert" style={styles.error}>
                  {error}
                </Text>
              ) : null}

              <TouchableOpacity
                testID="save-profile"
                accessibilityRole="button"
                disabled={saving}
                onPress={save}
                style={[
                  styles.saveButton,
                  { backgroundColor: isDark ? '#0F766E' : primary, opacity: saving ? 0.7 : 1 },
                ]}
              >
                {saving ? (
                  <ActivityIndicator color="#FFFFFF" />
                ) : (
                  <Text style={styles.saveText}>SAVE CHANGES</Text>
                )}
              </TouchableOpacity>

              <TouchableOpacity
                accessibilityRole="button"
                disabled={saving}
                onPress={cancelEditing}
                style={styles.cancelButton}
              >
                <Text style={[styles.cancelText, { color: muted }]}>Cancel</Text>
              </TouchableOpacity>
            </View>
          )}

          {/* Member info only: remove this member from the group. */}
          {!editing && isMember && source?.id && groupId ? (
            <TouchableOpacity
              testID="remove-member"
              accessibilityRole="button"
              accessibilityLabel={`Remove ${name} from group`}
              disabled={removing}
              onPress={removeMember}
              style={[
                styles.removeButton,
                { borderColor: border, opacity: removing ? 0.7 : 1 },
              ]}
            >
              {removing ? (
                <ActivityIndicator color="#DC2626" />
              ) : (
                <>
                  <Icon name="person-remove-outline" size={18} color="#DC2626" />
                  <Text style={styles.removeText}>REMOVE FROM GROUP</Text>
                </>
              )}
            </TouchableOpacity>
          ) : null}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
};

const InfoRow = ({ icon, label, value, text, muted, border, last = false }) => (
  <View
    style={[
      styles.infoRow,
      !last && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: border },
    ]}
  >
    <Icon name={icon} size={20} color={muted} style={styles.infoIcon} />
    <View style={styles.infoBody}>
      <Text style={[styles.infoLabel, { color: muted }]}>{label}</Text>
      <Text style={[styles.infoValue, { color: text }]}>{value}</Text>
    </View>
  </View>
);

const formatDate = value => {
  if (!value) return 'Not available';

  const date = parseInstant(value);

  if (!date) {
    return String(value);
  }

  return formatPktDate(date);
};

const styles = StyleSheet.create({
  screen: { flex: 1 },
  flex: { flex: 1 },
  header: {
    minHeight: 58,
    paddingHorizontal: 8,
    flexDirection: 'row',
    alignItems: 'center',
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  headerButton: {
    minWidth: 56,
    minHeight: 44,
    justifyContent: 'center',
    alignItems: 'center',
  },
  headerTitle: {
    flex: 1,
    textAlign: 'center',
    fontSize: 17,
    fontWeight: '800',
  },
  headerAction: { fontSize: 13, fontWeight: '700' },
  content: {
    width: '100%',
    maxWidth: 640,
    alignSelf: 'center',
    padding: 18,
    paddingBottom: 40,
  },
  hero: {
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 18,
    paddingVertical: 28,
    paddingHorizontal: 20,
  },
  avatar: {
    width: 108,
    height: 108,
    borderRadius: 54,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 16,
  },
  avatarText: { fontSize: 44, fontWeight: '800' },
  name: { fontSize: 24, fontWeight: '800', textAlign: 'center' },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 8, justifyContent: 'center' },
  subtitle: { fontSize: 15, marginTop: 6, textAlign: 'center' },
  editingHint: { fontSize: 13, lineHeight: 19, textAlign: 'center' },
  badge: {
    marginTop: 14,
    paddingHorizontal: 13,
    paddingVertical: 6,
    borderRadius: 14,
  },
  badgeText: { fontSize: 11, fontWeight: '800', letterSpacing: 0.4 },
  quickActions: {
    flexDirection: 'row',
    justifyContent: 'center',
    marginTop: 18,
  },
  quickAction: { alignItems: 'center', minWidth: 74 },
  quickIcon: {
    width: 52,
    height: 52,
    borderRadius: 26,
    borderWidth: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  quickLabel: { fontSize: 12, fontWeight: '700', marginTop: 7 },
  card: {
    borderWidth: 1,
    borderRadius: 16,
    padding: 18,
    marginTop: 18,
  },
  sectionTitle: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.8,
    marginBottom: 8,
  },
  infoRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 14 },
  infoIcon: { width: 28 },
  infoBody: { flex: 1 },
  infoLabel: { fontSize: 11, fontWeight: '700', letterSpacing: 0.4 },
  infoValue: { fontSize: 15, marginTop: 3 },
  label: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.6,
    marginBottom: 7,
    marginTop: 10,
  },
  input: {
    minHeight: 48,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 13,
    fontSize: 14,
    marginBottom: 8,
  },
  hint: { fontSize: 11, lineHeight: 17, marginTop: 4, marginBottom: 6 },
  error: { color: '#DC2626', fontSize: 12, lineHeight: 18, marginTop: 10 },
  saveButton: {
    minHeight: 50,
    borderRadius: 25,
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: 18,
  },
  saveText: { color: '#FFFFFF', fontWeight: '800', fontSize: 13, letterSpacing: 0.5 },
  cancelButton: {
    minHeight: 44,
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: 6,
  },
  cancelText: { fontSize: 13, fontWeight: '700' },
  removeButton: {
    minHeight: 50,
    borderRadius: 25,
    borderWidth: 1,
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: 14,
  },
  removeText: {
    color: '#DC2626',
    fontWeight: '800',
    fontSize: 13,
    letterSpacing: 0.5,
    marginLeft: 8,
  },
  missing: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 30 },
  missingText: { fontSize: 14, marginTop: 14, textAlign: 'center' },
  missingAction: { fontSize: 14, fontWeight: '800', marginTop: 18 },
});

export default ContactProfileScreen;
import { apiClient } from '../utils/apiClient';

// VIP Persons Management — a user's own private saved-people list.
// Entirely separate from Contacts/Groups: a VIP person is never a
// registered account, never a group member, never a task recipient.
export const getVipPersons = () => apiClient('/VipPerson');

export const getVipPerson = id => apiClient(`/VipPerson/${encodeURIComponent(id)}`);

export const createVipPerson = payload =>
  apiClient('/VipPerson', { method: 'POST', body: JSON.stringify(payload) });

export const updateVipPerson = (id, payload) =>
  apiClient(`/VipPerson/${encodeURIComponent(id)}`, { method: 'PUT', body: JSON.stringify(payload) });

export const deleteVipPerson = id =>
  apiClient(`/VipPerson/${encodeURIComponent(id)}`, { method: 'DELETE' });

// Registered user ids matching one of the caller's own VIP persons by
// phone number (see Services/VipPersonMatcher.cs). Used to show a VIP
// badge wherever a person's numeric id is already displayed.
export const getVipUserIds = () => apiClient('/VipPerson/vip-user-ids');

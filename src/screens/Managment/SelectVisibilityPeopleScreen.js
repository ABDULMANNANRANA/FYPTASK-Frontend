import React, { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  SafeAreaView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import Icon from '@react-native-vector-icons/ionicons';
import { useTheme } from '../../context/ThemeContext';
import { useContacts } from '../../hooks/useContacts';
import {
  getVisibilityPickerDraft,
  setPickedVisibilityPeople,
} from '../../services/taskVisibilityPicker';

/**
 * "Selected People" picker for Custom Task Privacy & Visibility
 * Management — reuses the same accepted-contacts source as
 * ContactManager.js (useContacts), and the same checkbox-toggle idiom
 * already used three times inside AddTaskForm.js (mentions, required
 * members, dependencies) for "pick several people from a list".
 *
 * Only accepted contacts that are registered users (a real
 * contactUserId) can be selected — a visibility grant needs an actual
 * account to grant access to.
 */
const SelectVisibilityPeopleScreen = ({ navigation }) => {
  const { theme, isDark } = useTheme();
  const contacts = useContacts();
  const [selected, setSelected] = useState(() => getVisibilityPickerDraft());
  const [search, setSearch] = useState('');

  const text = theme.text || '#0F172A';
  const muted = theme.subText || '#64748B';
  const primary = theme.primary || '#0284C7';
  const border = theme.border || (isDark ? '#334155' : '#D8E1EA');
  const surface = theme.card || (isDark ? '#1E293B' : '#FFFFFF');
  const bg = theme.bg || (isDark ? '#0F172A' : '#F1F5F9');

  const eligible = useMemo(
    () => contacts.contacts.filter(person => Number.isSafeInteger(Number(person.contactUserId)) && Number(person.contactUserId) > 0),
    [contacts.contacts],
  );

  const shown = useMemo(() => {
    const query = search.trim().toLowerCase();

    if (!query) return eligible;

    return eligible.filter(person =>
      `${person.name} ${person.phone}`.toLowerCase().includes(query));
  }, [eligible, search]);

  const toggle = userId => {
    setSelected(current =>
      current.includes(userId)
        ? current.filter(id => id !== userId)
        : [...current, userId]);
  };

  const save = () => {
    setPickedVisibilityPeople(selected);
    navigation.goBack();
  };

  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: bg }]}>
      <StatusBar barStyle={isDark ? 'light-content' : 'dark-content'} backgroundColor={bg} />

      <View style={[styles.header, { borderBottomColor: border }]}>
        <TouchableOpacity
          accessibilityLabel="Go back"
          onPress={() => navigation.goBack()}
          style={styles.action}
        >
          <Icon name="arrow-back" size={24} color={text} />
        </TouchableOpacity>
        <Text style={[styles.title, { color: text }]}>Selected People</Text>
        <View style={styles.action} />
      </View>

      <View style={[styles.summary, { backgroundColor: surface, borderColor: border }]}>
        <View style={[styles.summaryIcon, { backgroundColor: `${primary}20` }]}>
          <Icon name="eye-outline" size={22} color={primary} />
        </View>
        <View style={styles.summaryText}>
          <Text style={[styles.summaryTitle, { color: text }]}>
            {selected.length} {selected.length === 1 ? 'Person' : 'People'} Selected
          </Text>
          <Text style={[styles.summarySubtitle, { color: muted }]}>
            Only these people, along with you, will be able to see this task.
          </Text>
        </View>
      </View>

      <View style={[styles.searchBox, { backgroundColor: surface, borderColor: border }]}>
        <Icon name="search-outline" size={18} color={muted} />
        <TextInput
          value={search}
          onChangeText={setSearch}
          placeholder="Search contacts"
          placeholderTextColor={muted}
          accessibilityLabel="Search contacts"
          style={[styles.searchInput, { color: text }]}
        />
      </View>

      {contacts.loading ? (
        <ActivityIndicator color={primary} style={styles.spinner} />
      ) : contacts.error ? (
        <View style={styles.center}>
          <Text style={styles.error}>{contacts.error}</Text>
          <TouchableOpacity onPress={() => contacts.reload()}>
            <Text style={[styles.retry, { color: primary }]}>Retry</Text>
          </TouchableOpacity>
        </View>
      ) : eligible.length === 0 ? (
        <View style={styles.center}>
          <Text style={[styles.emptyText, { color: muted }]}>
            None of your contacts are registered app users yet. Add visibility for
            them once they have an account.
          </Text>
        </View>
      ) : (
        <View style={styles.list}>
          {shown.map(person => {
            const userId = Number(person.contactUserId);
            const checked = selected.includes(userId);

            return (
              <TouchableOpacity
                key={person.id}
                onPress={() => toggle(userId)}
                accessibilityRole="checkbox"
                accessibilityState={{ checked }}
                style={[styles.row, { borderBottomColor: border }]}
              >
                <View style={[styles.avatar, { backgroundColor: `${primary}20` }]}>
                  <Text style={[styles.avatarText, { color: primary }]}>
                    {person.name ? person.name.charAt(0).toUpperCase() : '?'}
                  </Text>
                </View>
                <View style={styles.rowText}>
                  <Text style={[styles.name, { color: text }]} numberOfLines={1}>
                    {person.name}
                  </Text>
                  {person.phone ? (
                    <Text style={[styles.phone, { color: muted }]} numberOfLines={1}>
                      {person.phone}
                    </Text>
                  ) : null}
                </View>
                <Icon
                  name={checked ? 'checkbox' : 'square-outline'}
                  size={23}
                  color={checked ? primary : muted}
                />
              </TouchableOpacity>
            );
          })}
          {shown.length === 0 ? (
            <Text style={[styles.emptyText, { color: muted }]}>No contacts match your search.</Text>
          ) : null}
        </View>
      )}

      <TouchableOpacity
        accessibilityRole="button"
        onPress={save}
        style={[styles.saveBtn, { backgroundColor: primary }]}
      >
        <Icon name="checkmark-outline" size={20} color="#FFFFFF" />
        <Text style={styles.saveText}>Save Selection</Text>
      </TouchableOpacity>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  screen: { flex: 1 },
  header: {
    paddingHorizontal: 16,
    paddingVertical: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderBottomWidth: 1,
  },
  action: { width: 32 },
  title: { fontSize: 17, fontWeight: '800' },
  summary: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    margin: 16,
    marginBottom: 8,
    padding: 14,
    borderRadius: 14,
    borderWidth: 1,
  },
  summaryIcon: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: 'center',
    justifyContent: 'center',
  },
  summaryText: { flex: 1 },
  summaryTitle: { fontSize: 15, fontWeight: '800' },
  summarySubtitle: { fontSize: 12, marginTop: 3, lineHeight: 17 },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginHorizontal: 16,
    marginBottom: 8,
    paddingHorizontal: 13,
    height: 44,
    borderRadius: 11,
    borderWidth: 1,
  },
  searchInput: { flex: 1, fontSize: 14 },
  spinner: { marginTop: 24 },
  center: { alignItems: 'center', padding: 24, gap: 8 },
  error: { color: '#DC2626', fontSize: 13, textAlign: 'center' },
  retry: { fontWeight: '700' },
  emptyText: { fontSize: 13, textAlign: 'center', lineHeight: 19, padding: 16 },
  list: { flex: 1, paddingHorizontal: 16 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  avatar: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: { fontSize: 15, fontWeight: '800' },
  rowText: { flex: 1 },
  name: { fontSize: 14, fontWeight: '700' },
  phone: { fontSize: 12, marginTop: 2 },
  saveBtn: {
    margin: 16,
    minHeight: 52,
    borderRadius: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 9,
  },
  saveText: { color: '#FFFFFF', fontSize: 15, fontWeight: '800' },
});

export default SelectVisibilityPeopleScreen;

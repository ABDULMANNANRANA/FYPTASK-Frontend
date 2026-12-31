import React, { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Modal,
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
import { useFocusEffect } from '@react-navigation/native';
import Icon from '@react-native-vector-icons/ionicons';
import { useTheme } from '../../context/ThemeContext';
import {
  createVipPerson,
  deleteVipPerson,
  getVipPersons,
  updateVipPerson,
} from '../../services/vipPersons';

// VIP Persons Management — a user's own private "important people"
// list. Entirely separate from Contacts/Groups: a VIP person is never
// a registered account, never selectable as a task recipient, never a
// group member. See Controllers/VipPersonController.cs for the backend
// side (every row scoped to the caller's own JWT user id).

const RELATIONSHIP_OPTIONS = [
  'Mother', 'Father', 'Brother', 'Sister', 'Wife', 'Husband',
  'Son', 'Daughter', 'Friend', 'Relative', 'Other',
];

// A relationship -> accent color map, purely cosmetic (badge color on
// each card). Falls back to a neutral grey for "Other"/unrecognized.
const RELATIONSHIP_COLORS = {
  Mother: '#DB2777', Father: '#2563EB', Wife: '#DB2777', Husband: '#2563EB',
  Brother: '#0891B2', Sister: '#C026D3', Son: '#0891B2', Daughter: '#C026D3',
  Friend: '#16A34A', Relative: '#D97706',
};
const relationshipColor = relationship => RELATIONSHIP_COLORS[relationship] || '#64748B';

const emptyForm = { personName: '', relationship: '', customRelationship: '', phoneNumber: '', notes: '' };

const VipPersonsScreen = ({ navigation }) => {
  const { theme, isDark } = useTheme();
  const text = theme.text || '#0F172A';
  const muted = theme.subText || '#64748B';
  const surface = theme.card || '#FFFFFF';
  const border = theme.border || (isDark ? '#334155' : '#DCE5E8');
  const input = isDark ? '#0F172A' : '#F8FAFC';
  const bg = theme.bg || (isDark ? '#0B1120' : '#EFF6FF');
  const primary = isDark ? '#60A5FA' : '#2563EB';

  const [people, setPeople] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');

  const [form, setForm] = useState(emptyForm);
  const [editingId, setEditingId] = useState(null);
  const [relationshipPickerOpen, setRelationshipPickerOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  const [detailPerson, setDetailPerson] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const response = await getVipPersons();
      setPeople(Array.isArray(response?.data) ? response.data : []);
    } catch (failure) {
      setError(failure?.message || 'Could not load your VIP persons.');
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const resetForm = () => {
    setForm(emptyForm);
    setEditingId(null);
  };

  const startEdit = person => {
    setEditingId(person.id);
    setForm({
      personName: person.personName || '',
      relationship: person.relationship || '',
      customRelationship: person.customRelationship || '',
      phoneNumber: person.phoneNumber || '',
      notes: person.notes || '',
    });
    setDetailPerson(null);
  };

  const canSubmit = form.personName.trim().length > 0 && form.relationship.trim().length > 0 &&
    (form.relationship !== 'Other' || form.customRelationship.trim().length > 0);

  const submit = async () => {
    if (!canSubmit || saving) return;
    setSaving(true);
    try {
      const payload = {
        personName: form.personName.trim(),
        relationship: form.relationship,
        customRelationship: form.relationship === 'Other' ? form.customRelationship.trim() : null,
        phoneNumber: form.phoneNumber.trim() || null,
        notes: form.notes.trim() || null,
      };
      if (editingId) {
        await updateVipPerson(editingId, payload);
        Alert.alert('Updated', 'VIP person updated successfully.');
      } else {
        await createVipPerson(payload);
        Alert.alert('Saved', 'VIP person saved successfully.');
      }
      resetForm();
      await load();
    } catch (failure) {
      Alert.alert('Could not save', failure?.message || 'Please try again.');
    } finally {
      setSaving(false);
    }
  };

  const confirmDelete = person => {
    Alert.alert(
      'Remove VIP Person?',
      'Are you sure you want to remove this person from your VIP list?',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            try {
              await deleteVipPerson(person.id);
              setDetailPerson(null);
              if (editingId === person.id) resetForm();
              await load();
            } catch (failure) {
              Alert.alert('Could not remove', failure?.message || 'Please try again.');
            }
          },
        },
      ],
    );
  };

  const query = search.trim().toLowerCase();
  const shown = query
    ? people.filter(person =>
        `${person.personName} ${person.relationship} ${person.customRelationship || ''} ${person.phoneNumber || ''}`
          .toLowerCase().includes(query))
    : people;

  const relationshipLabel = person =>
    person.relationship === 'Other' ? (person.customRelationship || 'Other') : person.relationship;

  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: bg }]}>
      <StatusBar barStyle={isDark ? 'light-content' : 'dark-content'} backgroundColor={bg} />

      <View style={styles.header}>
        <TouchableOpacity
          accessibilityLabel="Go back"
          accessibilityRole="button"
          onPress={() => navigation.goBack()}
          style={[styles.headerButton, { backgroundColor: surface, borderColor: border }]}
        >
          <Icon name="arrow-back" size={21} color={text} />
        </TouchableOpacity>
        <View style={styles.headerTitleRow}>
          <Icon name="star" size={20} color="#F59E0B" />
          <Text style={[styles.headerTitle, { color: text }]}>VIP Persons</Text>
        </View>
        <View style={styles.headerButton} />
      </View>
      <Text style={[styles.headerSubtitle, { color: muted }]}>Manage your important people</Text>

      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
          {/* ---- Add / Edit VIP Person ---- */}
          <View style={[styles.card, { backgroundColor: surface, borderColor: border }]}>
            <Text style={[styles.cardTitle, { color: text }]}>
              {editingId ? 'Edit VIP Person' : 'Add VIP Person'}
            </Text>

            <Text style={[styles.label, { color: text }]}>Person Name</Text>
            <TextInput
              value={form.personName}
              onChangeText={value => setForm(current => ({ ...current, personName: value }))}
              placeholder="e.g. Mother, Father, Best Friend"
              placeholderTextColor={muted}
              maxLength={150}
              style={[styles.input, { color: text, backgroundColor: input, borderColor: border }]}
            />

            <Text style={[styles.label, { color: text }]}>Relationship</Text>
            <TouchableOpacity
              onPress={() => setRelationshipPickerOpen(true)}
              style={[styles.input, styles.pickerField, { backgroundColor: input, borderColor: border }]}
            >
              <Text style={{ color: form.relationship ? text : muted, fontSize: 14 }}>
                {form.relationship || 'Select a relationship'}
              </Text>
              <Icon name="chevron-down" size={17} color={muted} />
            </TouchableOpacity>

            {form.relationship === 'Other' ? (
              <>
                <Text style={[styles.label, { color: text }]}>Custom Relationship</Text>
                <TextInput
                  value={form.customRelationship}
                  onChangeText={value => setForm(current => ({ ...current, customRelationship: value }))}
                  placeholder="e.g. Mentor, Neighbor"
                  placeholderTextColor={muted}
                  maxLength={150}
                  style={[styles.input, { color: text, backgroundColor: input, borderColor: border }]}
                />
              </>
            ) : null}

            <Text style={[styles.label, { color: text }]}>Phone Number (optional)</Text>
            <TextInput
              value={form.phoneNumber}
              onChangeText={value => setForm(current => ({ ...current, phoneNumber: value }))}
              placeholder="03XXXXXXXXX"
              placeholderTextColor={muted}
              keyboardType="phone-pad"
              maxLength={20}
              style={[styles.input, { color: text, backgroundColor: input, borderColor: border }]}
            />

            <Text style={[styles.label, { color: text }]}>Notes (optional)</Text>
            <TextInput
              value={form.notes}
              onChangeText={value => setForm(current => ({ ...current, notes: value }))}
              placeholder="Anything worth remembering about this person"
              placeholderTextColor={muted}
              multiline
              maxLength={1000}
              style={[styles.input, styles.notesInput, { color: text, backgroundColor: input, borderColor: border }]}
            />

            <View style={styles.formActions}>
              {editingId ? (
                <TouchableOpacity onPress={resetForm} style={[styles.cancelBtn, { borderColor: border }]}>
                  <Text style={[styles.cancelBtnText, { color: muted }]}>Cancel</Text>
                </TouchableOpacity>
              ) : null}
              <TouchableOpacity
                disabled={!canSubmit || saving}
                onPress={submit}
                style={[styles.saveBtn, { backgroundColor: primary, opacity: !canSubmit || saving ? 0.6 : 1 }]}
              >
                {saving ? (
                  <ActivityIndicator color="#FFFFFF" />
                ) : (
                  <>
                    <Icon name="save-outline" size={16} color="#FFFFFF" />
                    <Text style={styles.saveBtnText}>{editingId ? 'Update VIP Person' : 'Save VIP Person'}</Text>
                  </>
                )}
              </TouchableOpacity>
            </View>
          </View>

          {/* ---- VIP Persons List ---- */}
          <View style={styles.listHeaderRow}>
            <Icon name="people" size={18} color={text} />
            <Text style={[styles.listHeaderTitle, { color: text }]}>
              My VIP Persons {people.length ? `– ${people.length} People` : ''}
            </Text>
          </View>

          <View style={[styles.searchRow, { backgroundColor: surface, borderColor: border }]}>
            <Icon name="search-outline" size={17} color={muted} />
            <TextInput
              value={search}
              onChangeText={setSearch}
              placeholder="Search by name, relationship, or phone"
              placeholderTextColor={muted}
              style={[styles.searchInput, { color: text }]}
            />
          </View>

          {loading ? (
            <ActivityIndicator color={primary} style={styles.spinner} />
          ) : error ? (
            <View style={styles.errorBox}>
              <Text style={styles.errorText}>{error}</Text>
              <TouchableOpacity onPress={load}><Text style={[styles.retry, { color: primary }]}>Retry</Text></TouchableOpacity>
            </View>
          ) : shown.length === 0 ? (
            <View style={styles.emptyBox}>
              <Icon name={search ? 'search-outline' : 'star-outline'} size={40} color={muted} />
              <Text style={[styles.emptyTitle, { color: text }]}>
                {search ? 'No matching VIP persons.' : 'No VIP persons added yet.'}
              </Text>
              {!search ? (
                <Text style={[styles.emptyText, { color: muted }]}>Use the form above to add your first VIP person.</Text>
              ) : null}
            </View>
          ) : (
            shown.map(person => (
              <TouchableOpacity
                key={person.id}
                onPress={() => setDetailPerson(person)}
                activeOpacity={0.75}
                style={[styles.personCard, { backgroundColor: surface, borderColor: border }]}
              >
                <View style={[styles.avatar, { backgroundColor: `${relationshipColor(person.relationship)}22` }]}>
                  <Text style={[styles.avatarText, { color: relationshipColor(person.relationship) }]}>
                    {String(person.personName || '?').charAt(0).toUpperCase()}
                  </Text>
                </View>
                <View style={styles.personBody}>
                  <Text style={[styles.personName, { color: text }]} numberOfLines={1}>{person.personName}</Text>
                  <View style={[styles.badge, { backgroundColor: `${relationshipColor(person.relationship)}22` }]}>
                    <Text style={[styles.badgeText, { color: relationshipColor(person.relationship) }]}>
                      {relationshipLabel(person)}
                    </Text>
                  </View>
                  {person.phoneNumber ? (
                    <View style={styles.detailRow}>
                      <Icon name="call-outline" size={13} color={muted} />
                      <Text style={[styles.detailText, { color: muted }]}>{person.phoneNumber}</Text>
                    </View>
                  ) : null}
                  {person.notes ? (
                    <Text style={[styles.notesPreview, { color: muted }]} numberOfLines={1}>{person.notes}</Text>
                  ) : null}
                </View>
                <View style={styles.cardActions}>
                  <TouchableOpacity onPress={() => startEdit(person)} style={styles.actionBtn}>
                    <Icon name="pencil-outline" size={19} color={primary} />
                  </TouchableOpacity>
                  <TouchableOpacity onPress={() => confirmDelete(person)} style={styles.actionBtn}>
                    <Icon name="trash-outline" size={19} color="#DC2626" />
                  </TouchableOpacity>
                </View>
              </TouchableOpacity>
            ))
          )}
        </ScrollView>
      </KeyboardAvoidingView>

      {/* ---- Relationship picker ---- */}
      <Modal visible={relationshipPickerOpen} transparent animationType="fade" onRequestClose={() => setRelationshipPickerOpen(false)}>
        <TouchableOpacity style={styles.modalOverlay} activeOpacity={1} onPress={() => setRelationshipPickerOpen(false)}>
          <View style={[styles.pickerSheet, { backgroundColor: surface }]}>
            <Text style={[styles.pickerTitle, { color: text }]}>Select Relationship</Text>
            {RELATIONSHIP_OPTIONS.map(option => (
              <TouchableOpacity
                key={option}
                onPress={() => { setForm(current => ({ ...current, relationship: option })); setRelationshipPickerOpen(false); }}
                style={[styles.pickerOption, { borderColor: border }]}
              >
                <Text style={{ color: form.relationship === option ? primary : text, fontWeight: form.relationship === option ? '700' : '400' }}>
                  {option}
                </Text>
                {form.relationship === option ? <Icon name="checkmark" size={18} color={primary} /> : null}
              </TouchableOpacity>
            ))}
          </View>
        </TouchableOpacity>
      </Modal>

      {/* ---- View Details ---- */}
      <Modal visible={!!detailPerson} transparent animationType="fade" onRequestClose={() => setDetailPerson(null)}>
        <TouchableOpacity style={styles.modalOverlay} activeOpacity={1} onPress={() => setDetailPerson(null)}>
          <TouchableOpacity activeOpacity={1} style={[styles.detailSheet, { backgroundColor: surface }]}>
            {detailPerson ? (
              <>
                <Text style={[styles.pickerTitle, { color: text }]}>{detailPerson.personName}</Text>
                <View style={[styles.badge, styles.detailBadge, { backgroundColor: `${relationshipColor(detailPerson.relationship)}22` }]}>
                  <Text style={[styles.badgeText, { color: relationshipColor(detailPerson.relationship) }]}>
                    {relationshipLabel(detailPerson)}
                  </Text>
                </View>
                <Text style={[styles.detailLine, { color: text }]}>
                  Phone: {detailPerson.phoneNumber || 'Not provided'}
                </Text>
                <Text style={[styles.detailLine, { color: text }]}>
                  Notes: {detailPerson.notes || 'None'}
                </Text>
                <View style={styles.detailActions}>
                  <TouchableOpacity onPress={() => startEdit(detailPerson)} style={[styles.detailActionBtn, { borderColor: border }]}>
                    <Icon name="pencil-outline" size={16} color={primary} />
                    <Text style={[styles.detailActionText, { color: primary }]}>Edit</Text>
                  </TouchableOpacity>
                  <TouchableOpacity onPress={() => setDetailPerson(null)} style={[styles.detailActionBtn, { borderColor: border }]}>
                    <Text style={[styles.detailActionText, { color: muted }]}>Close</Text>
                  </TouchableOpacity>
                </View>
              </>
            ) : null}
          </TouchableOpacity>
        </TouchableOpacity>
      </Modal>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  screen: { flex: 1 },
  flex: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingTop: 10 },
  headerButton: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', borderWidth: 1 },
  headerTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  headerTitle: { fontSize: 19, fontWeight: '800' },
  headerSubtitle: { fontSize: 12, textAlign: 'center', marginTop: 4, marginBottom: 6 },
  content: { padding: 16, paddingBottom: 32 },
  card: { borderWidth: 1, borderRadius: 16, padding: 16, marginBottom: 18 },
  cardTitle: { fontSize: 15, fontWeight: '800', marginBottom: 12 },
  label: { fontSize: 12, fontWeight: '700', marginTop: 10, marginBottom: 6 },
  input: { minHeight: 46, borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, fontSize: 14 },
  notesInput: { minHeight: 70, textAlignVertical: 'top', paddingTop: 10 },
  pickerField: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  formActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 10, marginTop: 16 },
  saveBtn: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 18, paddingVertical: 12, borderRadius: 24 },
  saveBtnText: { color: '#FFFFFF', fontWeight: '700', fontSize: 13 },
  cancelBtn: { paddingHorizontal: 16, paddingVertical: 12, borderRadius: 24, borderWidth: 1 },
  cancelBtnText: { fontWeight: '700', fontSize: 13 },
  listHeaderRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 10 },
  listHeaderTitle: { fontSize: 15, fontWeight: '800' },
  searchRow: { flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1, borderRadius: 12, paddingHorizontal: 12, minHeight: 44, marginBottom: 14 },
  searchInput: { flex: 1, fontSize: 13 },
  spinner: { marginVertical: 24 },
  errorBox: { paddingVertical: 20, alignItems: 'center', gap: 8 },
  errorText: { color: '#DC2626', fontSize: 13, textAlign: 'center' },
  retry: { fontWeight: '700' },
  emptyBox: { alignItems: 'center', paddingVertical: 36, gap: 8 },
  emptyTitle: { fontSize: 14, fontWeight: '700' },
  emptyText: { fontSize: 12, textAlign: 'center' },
  personCard: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, borderWidth: 1, borderRadius: 14, padding: 14, marginBottom: 10 },
  avatar: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  avatarText: { fontSize: 17, fontWeight: '800' },
  personBody: { flex: 1, gap: 4 },
  personName: { fontSize: 14, fontWeight: '700' },
  badge: { alignSelf: 'flex-start', borderRadius: 10, paddingHorizontal: 9, paddingVertical: 3 },
  badgeText: { fontSize: 11, fontWeight: '700' },
  detailRow: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 2 },
  detailText: { fontSize: 12 },
  notesPreview: { fontSize: 11.5, marginTop: 2 },
  cardActions: { gap: 4 },
  actionBtn: { padding: 6 },
  modalOverlay: { flex: 1, backgroundColor: 'rgba(15,23,42,0.35)', justifyContent: 'center', padding: 24 },
  pickerSheet: { borderRadius: 16, padding: 18, maxHeight: '80%' },
  pickerTitle: { fontSize: 16, fontWeight: '800', marginBottom: 12 },
  pickerOption: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 12, borderBottomWidth: 1 },
  detailSheet: { borderRadius: 16, padding: 20, gap: 6 },
  detailBadge: { marginBottom: 6 },
  detailLine: { fontSize: 13, marginTop: 4 },
  detailActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 10, marginTop: 16 },
  detailActionBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 14, paddingVertical: 10, borderRadius: 20, borderWidth: 1 },
  detailActionText: { fontWeight: '700', fontSize: 13 },
});

export default VipPersonsScreen;

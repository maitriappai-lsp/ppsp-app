// SCREEN 1 (Admin): Masters -- tabbed Resources / Geo / Beneficiaries / Allocations / Students /
// Materials / Books / Audit Categories / System Parameters, plus Update Students /
// Update Books / Update Stock (the facilitators' own lists, for any beneficiary the admin picks).
// Full Add/Edit/Delete on each, plus an "Import from Excel" stub (real
// version parses an .xlsx with exceljs/SheetJS server-side and upserts by
// code, per Section 6 -- picking a file here just simulates that).
//
// Layout: each tab shows its list of records first, with a round "+" button
// at the top right. Tapping "+" opens the Add form in a bottom-sheet popup.
// Row actions (edit / deactivate / delete) are compact icons.
import React, { useEffect, useState } from 'react';
import {
  ScrollView,
  Text,
  View,
  Alert,
  TouchableOpacity,
  Modal,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as DocumentPicker from 'expo-document-picker';
import * as Location from 'expo-location';
import { useData } from '../../data/store';
import { useAuth } from '../../context/AuthContext';
import { ROLES, isProgrammeAdmin, canEditTable } from '../../utils/roles';
import { apiPost } from '../../data/api';
import { todayLocalYMD } from '../../utils/date';
import { Screen, Card, Chip, Field, Select, PrimaryButton, SecondaryButton, SectionLabel, DateField } from '../../components/UI';
import { AddButton, IconButton, ListHeader, AddModal, ImportFromExcel } from '../../components/MasterParts';
import { MaterialsTab, StudentsTab, BooksTab, AllocationsTab, AuditCategoriesTab } from './PpspMasterTabs';
import { AdminUpdateTab } from '../facilitator/UpdateScreen';
import { colors, spacing } from '../../theme';

const TABS = ['Resources', 'Geo', 'Beneficiaries', 'Allocations', 'Students', 'Materials', 'Books', 'Audit Categories', 'System Parameters', 'Update Students', 'Update Books', 'Update Stock'];

// One small icon tile per master, laid out four to a row so all eight are
// visible at once -- no sideways scrolling to find a master.
const TAB_ICONS = {
  Resources: 'people-outline',
  Geo: 'location-outline',
  Beneficiaries: 'school-outline',
  Allocations: 'swap-horizontal-outline',
  Students: 'person-outline',
  Materials: 'cube-outline',
  Books: 'book-outline',
  'Audit Categories': 'checkmark-done-outline',
  'System Parameters': 'settings-outline',
  'Update Students': 'people-circle-outline',
  'Update Books': 'library-outline',
  'Update Stock': 'albums-outline',
};

export default function MastersScreen() {
  const { currentUser } = useAuth();
  // A Programme Admin has no System Parameters tab.
  const tabs = isProgrammeAdmin(currentUser?.role) ? TABS.filter((t) => t !== 'System Parameters') : TABS;
  const [tab, setTab] = useState('Resources');
  // The beneficiary picked on the three Update tabs; kept here so it stays selected when you switch between them.
  const [updateBeneficiaryId, setUpdateBeneficiaryId] = useState('');

  return (
    <Screen>
      <Text style={{ fontSize: 20, fontWeight: '800', color: colors.text, marginBottom: spacing.sm }}>
        Masters
      </Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -3, marginBottom: spacing.sm }}>
        {tabs.map((t) => {
          const on = tab === t;
          return (
            <View key={t} style={{ width: '25%', padding: 3 }}>
              <TouchableOpacity
                onPress={() => setTab(t)}
                style={{
                  height: 62,
                  borderRadius: 10,
                  borderWidth: 1,
                  borderColor: on ? colors.primary : colors.border,
                  backgroundColor: on ? colors.primary : colors.chipBg,
                  alignItems: 'center',
                  justifyContent: 'center',
                  paddingHorizontal: 2,
                }}
              >
                <Ionicons name={TAB_ICONS[t]} size={20} color={on ? '#fff' : colors.primary} />
                <Text
                  numberOfLines={2}
                  style={{ fontSize: 10, fontWeight: '700', textAlign: 'center', marginTop: 2, color: on ? '#fff' : colors.text }}
                >
                  {t}
                </Text>
              </TouchableOpacity>
            </View>
          );
        })}
      </View>
      {tab === 'Resources' && <ResourcesTab />}
      {tab === 'Geo' && <GeoTab />}
      {tab === 'Beneficiaries' && <BeneficiariesTab />}
      {tab === 'Allocations' && <AllocationsTab />}
      {tab === 'Students' && <StudentsTab />}
      {tab === 'Materials' && <MaterialsTab />}
      {tab === 'Books' && <BooksTab />}
      {tab === 'Audit Categories' && <AuditCategoriesTab />}
      {tab === 'System Parameters' && !isProgrammeAdmin(currentUser?.role) && <SystemParametersTab />}
      {tab === 'Update Students' && <AdminUpdateTab section="students" beneficiaryId={updateBeneficiaryId} onBeneficiaryChange={setUpdateBeneficiaryId} />}
      {tab === 'Update Books' && <AdminUpdateTab section="books" beneficiaryId={updateBeneficiaryId} onBeneficiaryChange={setUpdateBeneficiaryId} />}
      {tab === 'Update Stock' && <AdminUpdateTab section="stock" beneficiaryId={updateBeneficiaryId} onBeneficiaryChange={setUpdateBeneficiaryId} />}
    </Screen>
  );
}

function ResourcesTab() {
  const { db, addRecord, updateRecord, deleteRecord, nextId, refresh } = useData();
  const { currentUser } = useAuth();
  const readOnly = !canEditTable(currentUser?.role, 'resources'); // Programme Admin: view only

  // Forgotten password: put it back to the default and make them choose a new one.
  function resetPassword(r) {
    Alert.alert(
      'Reset password',
      `Reset ${r.name}'s password to the default (changeme123)?\n\nThey will be asked to choose a new password the next time they sign in.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Reset',
          style: 'destructive',
          onPress: async () => {
            try {
              const res = await apiPost('/api/auth/reset-password', { resourceId: r.id });
              refresh().catch(() => {});
              Alert.alert('Password reset', `${res.name}'s password is now ${res.defaultPassword}. Tell them to sign in with it; they will be asked to set a new one.`);
            } catch (e) {
              Alert.alert('Could not reset', e.message || 'Please try again.');
            }
          },
        },
      ]
    );
  }
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [type, setType] = useState('Volunteer');
  const [role, setRole] = useState('Facilitator');
  const [contractStart, setContractStart] = useState('');
  const [contractEnd, setContractEnd] = useState('');
  const [saving, setSaving] = useState(false);
  const [showAdd, setShowAdd] = useState(false);

  const [editingId, setEditingId] = useState(null);
  const [editName, setEditName] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editType, setEditType] = useState('Volunteer');
  const [editRole, setEditRole] = useState('Facilitator');
  const [editContractStart, setEditContractStart] = useState('');
  const [editContractEnd, setEditContractEnd] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);

  const datePattern = /^\d{4}-\d{2}-\d{2}$/;

  async function addResource() {
    if (!name || !phone) return Alert.alert('Missing fields', 'Name and phone are required.');
    if (contractStart && !datePattern.test(contractStart)) {
      return Alert.alert('Invalid date', 'Contract start should be in YYYY-MM-DD format, e.g. 2026-06-01.');
    }
    if (contractEnd && !datePattern.test(contractEnd)) {
      return Alert.alert('Invalid date', 'Contract end should be in YYYY-MM-DD format, e.g. 2027-05-31.');
    }
    setSaving(true);
    try {
      await addRecord('resources', {
        id: nextId('R', 'resources'),
        name,
        phone,
        email: '',
        address: '',
        type,
        role,
        bloodGroup: '',
        emergencyContact: '',
        contractStart: contractStart || todayLocalYMD(),
        contractEnd,
        facialDataCaptured: false,
        password: 'changeme123',
        mustChangePassword: true,
      });
      Alert.alert(
        'Saved',
        `${name} added. Default password is changeme123 (they'll be asked to change it on first login).`,
        [{ text: 'OK', onPress: () => setShowAdd(false) }]
      );
      setName('');
      setPhone('');
      setContractStart('');
      setContractEnd('');
    } catch (e) {
      Alert.alert('Could not add', e.message || 'Please try again.');
    } finally {
      setSaving(false);
    }
  }

  function startEdit(r) {
    setEditingId(r.id);
    setEditName(r.name || '');
    setEditPhone(r.phone || '');
    setEditType(r.type || 'Volunteer');
    setEditRole(r.role || 'Facilitator');
    setEditContractStart(r.contractStart || '');
    setEditContractEnd(r.contractEnd || '');
  }

  function cancelEdit() {
    setEditingId(null);
  }

  async function saveEdit() {
    if (!editName || !editPhone) return Alert.alert('Missing fields', 'Name and phone are required.');
    if (editContractStart && !datePattern.test(editContractStart)) {
      return Alert.alert('Invalid date', 'Contract start should be in YYYY-MM-DD format, e.g. 2026-06-01.');
    }
    if (editContractEnd && !datePattern.test(editContractEnd)) {
      return Alert.alert('Invalid date', 'Contract end should be in YYYY-MM-DD format, e.g. 2027-05-31.');
    }
    setSavingEdit(true);
    try {
      await updateRecord('resources', editingId, {
        name: editName,
        phone: editPhone,
        type: editType,
        role: editRole,
        contractStart: editContractStart,
        contractEnd: editContractEnd,
      });
      Alert.alert('Saved', 'Resource updated.');
      setEditingId(null);
    } catch (e) {
      Alert.alert('Could not save', e.message || 'Please try again.');
    } finally {
      setSavingEdit(false);
    }
  }

  async function toggleActive(r) {
    const nextActive = !(r.active !== false); // treat missing/undefined as active
    Alert.alert(
      nextActive ? 'Reactivate resource' : 'Deactivate resource',
      nextActive
        ? `${r.name} will be able to log in again.`
        : `${r.name} won't be able to log in until reactivated. Their past records stay intact.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: nextActive ? 'Reactivate' : 'Deactivate',
          style: nextActive ? 'default' : 'destructive',
          onPress: async () => {
            try {
              await updateRecord('resources', r.id, { active: nextActive });
            } catch (e) {
              Alert.alert('Could not update', e.message || 'Please try again.');
            }
          },
        },
      ]
    );
  }

  return (
    <ScrollView showsVerticalScrollIndicator={false}>
      <ListHeader
        title="Resources"
        count={db.resources.length}
        onAdd={readOnly ? undefined : () => setShowAdd(true)}
        addLabel="Add resource"
      />

      <AddModal visible={showAdd} title="Add resource" onClose={() => setShowAdd(false)}>
        <Field label="Name" value={name} onChangeText={setName} placeholder="Full name" />
        <Field label="Phone" value={phone} onChangeText={setPhone} keyboardType="phone-pad" placeholder="98400 XXXXX" />
        <SectionLabel>Resource type</SectionLabel>
        <Select
          value={type}
          onSelect={setType}
          options={['Volunteer', 'Honorary Staff', 'Staff'].map((v) => ({ value: v, label: v }))}
        />
        <SectionLabel>Role</SectionLabel>
        <Select
          value={role}
          onSelect={setRole}
          options={ROLES.map((v) => ({ value: v, label: v }))}
        />
        <View style={{ flexDirection: 'row', gap: spacing.md }}>
          <View style={{ flex: 1 }}>
            <DateField label="Contract start" value={contractStart} onChange={setContractStart} placeholder="Default: today" />
          </View>
          <View style={{ flex: 1 }}>
            <DateField label="Contract end (optional)" value={contractEnd} onChange={setContractEnd} />
          </View>
        </View>
        <Text style={{ color: colors.textMuted, fontSize: 12, marginBottom: spacing.sm }}>
          Facial data is captured on-device at onboarding. Aadhar is verified
          manually and never stored.
        </Text>
        <PrimaryButton title={saving ? 'Saving...' : 'Add resource'} onPress={addResource} disabled={saving} />
      </AddModal>

      {db.resources.map((r) => {
        const isActive = r.active !== false;
        return editingId === r.id ? (
          <Card key={r.id}>
            <SectionLabel>Edit resource</SectionLabel>
            <Field label="Name" value={editName} onChangeText={setEditName} placeholder="Full name" />
            <Field label="Phone" value={editPhone} onChangeText={setEditPhone} keyboardType="phone-pad" />
            <SectionLabel>Resource type</SectionLabel>
            <Select
              value={editType}
              onSelect={setEditType}
              options={['Volunteer', 'Honorary Staff', 'Staff'].map((v) => ({ value: v, label: v }))}
            />
            <SectionLabel>Role</SectionLabel>
            <Select
              value={editRole}
              onSelect={setEditRole}
              options={ROLES.map((v) => ({ value: v, label: v }))}
            />
            <View style={{ flexDirection: 'row', gap: spacing.md }}>
              <View style={{ flex: 1 }}>
                <DateField label="Contract start" value={editContractStart} onChange={setEditContractStart} />
              </View>
              <View style={{ flex: 1 }}>
                <DateField label="Contract end (optional)" value={editContractEnd} onChange={setEditContractEnd} />
              </View>
            </View>
            <View style={{ flexDirection: 'row', gap: spacing.sm }}>
              <View style={{ flex: 1 }}>
                <PrimaryButton title={savingEdit ? 'Saving...' : 'Save'} onPress={saveEdit} disabled={savingEdit} />
              </View>
              <View style={{ flex: 1 }}>
                <SecondaryButton title="Cancel" onPress={cancelEdit} />
              </View>
            </View>
          </Card>
        ) : (
          <Card key={r.id} style={!isActive ? { opacity: 0.6 } : undefined}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              <View style={{ flex: 1, marginRight: spacing.sm }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xs }}>
                  <Text style={{ fontWeight: '700', color: colors.text }}>{r.name}</Text>
                  {!isActive && (
                    <Text style={{ color: colors.red, fontWeight: '700', fontSize: 11 }}>INACTIVE</Text>
                  )}
                </View>
                <Text style={{ color: colors.textMuted, fontSize: 12 }}>
                  {r.id} - {r.type} - {r.role}
                </Text>
                <Text style={{ color: colors.textMuted, fontSize: 12 }}>
                  Contract: {r.contractStart || '—'} to {r.contractEnd || 'open-ended'}
                </Text>
              </View>
              <View style={{ flexDirection: 'row', alignItems: 'flex-start', display: readOnly ? 'none' : 'flex' }}>
                <IconButton name="create-outline" color={colors.primary} label="Edit" onPress={() => startEdit(r)} />
                <IconButton name="key-outline" color={colors.primary} label="Reset password" onPress={() => resetPassword(r)} />
                <IconButton
                  name={isActive ? 'pause-circle-outline' : 'play-circle-outline'}
                  color={isActive ? colors.amber : colors.green}
                  label={isActive ? 'Deactivate' : 'Reactivate'}
                  onPress={() => toggleActive(r)}
                />
                <IconButton
                  name="trash-outline"
                  color={colors.red}
                  label="Delete"
                  onPress={() =>
                    Alert.alert('Delete resource', `Remove ${r.name}?`, [
                      { text: 'Cancel', style: 'cancel' },
                      { text: 'Delete', style: 'destructive', onPress: () => deleteRecord('resources', r.id).catch((e) => Alert.alert('Could not delete', e.message || 'Please try again.')) },
                    ])
                  }
                />
              </View>
            </View>
          </Card>
        );
      })}

      {!readOnly && (
        <ImportFromExcel
          label="resources"
          table="resources"
          columnsHint="Name, Phone, Email, Address, Type, Role, Blood Group, Emergency Contact, Contract Start, Contract End"
        />
      )}
    </ScrollView>
  );
}

function BeneficiariesTab() {
  const { db, addRecord, updateRecord, deleteRecord, nextId, getGeo } = useData();
  const { currentUser } = useAuth();
  const readOnly = !canEditTable(currentUser?.role, 'beneficiaries'); // Programme Admin: view only
  const geoOptions = db.geo.map((g) => ({ value: g.id, label: `${g.school}${g.label ? ' - ' + g.label : ''}` }));

  const [geoId, setGeoId] = useState(geoOptions[0]?.value || '');
  const [school, setSchool] = useState(db.geo[0]?.school || '');
  const [klass, setKlass] = useState('');
  const [section, setSection] = useState('');

  const [editingId, setEditingId] = useState(null);
  const [editGeoId, setEditGeoId] = useState('');
  const [editSchool, setEditSchool] = useState('');
  const [editKlass, setEditKlass] = useState('');
  const [editSection, setEditSection] = useState('');

  const [saving, setSaving] = useState(false);
  const [savingEdit, setSavingEdit] = useState(false);
  const [showAdd, setShowAdd] = useState(false);

  function selectGeo(id) {
    setGeoId(id);
    const g = db.geo.find((x) => x.id === id);
    if (g) setSchool(g.school);
  }

  function selectEditGeo(id) {
    setEditGeoId(id);
    const g = db.geo.find((x) => x.id === id);
    if (g) setEditSchool(g.school);
  }

  async function add() {
    if (!school || !klass) return Alert.alert('Missing fields', 'School and class are required.');
    setSaving(true);
    try {
      await addRecord('beneficiaries', {
        id: nextId('EC', 'beneficiaries'),
        school,
        class: klass,
        section,
        geoId: geoId || '',
      });
      Alert.alert('Saved', 'Beneficiary added.', [{ text: 'OK', onPress: () => setShowAdd(false) }]);
      setKlass('');
      setSection('');
    } catch (e) {
      Alert.alert('Could not add', e.message || 'Please try again.');
    } finally {
      setSaving(false);
    }
  }

  function startEdit(b) {
    setEditingId(b.id);
    setEditGeoId(b.geoId || '');
    setEditSchool(b.school || '');
    setEditKlass(b.class || '');
    setEditSection(b.section || '');
  }

  function cancelEdit() {
    setEditingId(null);
  }

  async function saveEdit() {
    if (!editSchool || !editKlass) return Alert.alert('Missing fields', 'School and class are required.');
    setSavingEdit(true);
    try {
      await updateRecord('beneficiaries', editingId, {
        school: editSchool,
        class: editKlass,
        section: editSection,
        geoId: editGeoId || '',
      });
      Alert.alert('Saved', 'Beneficiary updated.');
      setEditingId(null);
    } catch (e) {
      Alert.alert('Could not save', e.message || 'Please try again.');
    } finally {
      setSavingEdit(false);
    }
  }

  return (
    <ScrollView showsVerticalScrollIndicator={false}>
      <ListHeader
        title="Beneficiaries"
        count={db.beneficiaries.length}
        onAdd={readOnly ? undefined : () => setShowAdd(true)}
        addLabel="Add beneficiary"
      />

      <AddModal visible={showAdd} title="Add beneficiary" onClose={() => setShowAdd(false)}>
        {geoOptions.length === 0 ? (
          <Text style={{ color: colors.textMuted, fontSize: 12, marginBottom: spacing.sm }}>
            No geofences set up yet -- you can still add this beneficiary, but
            attendance geofence checks won't work for it until you add one on
            the Geo tab and edit this beneficiary to link it.
          </Text>
        ) : (
          <>
            <SectionLabel>Geofence</SectionLabel>
            <Select value={geoId} onSelect={selectGeo} options={geoOptions} />
            <Text style={{ color: colors.textMuted, fontSize: 12, marginBottom: spacing.sm }}>
              Picking a geofence fills in the school name below -- edit it if
              you want a more specific name (e.g. a wing or campus name).
            </Text>
          </>
        )}
        <Field label="School" value={school} onChangeText={setSchool} placeholder="School name" />
        <Field label="Class" value={klass} onChangeText={setKlass} placeholder="Class 6" />
        <Field label="Section" value={section} onChangeText={setSection} placeholder="A" />
        <PrimaryButton title={saving ? 'Saving...' : 'Add beneficiary'} onPress={add} disabled={saving} />
      </AddModal>

      {db.beneficiaries.map((b) => {
        const g = getGeo(b.geoId);
        return editingId === b.id ? (
          <Card key={b.id}>
            <SectionLabel>Edit beneficiary</SectionLabel>
            <SectionLabel>Geofence</SectionLabel>
            {geoOptions.length > 0 && <Select value={editGeoId} onSelect={selectEditGeo} options={geoOptions} />}
            <Field label="School" value={editSchool} onChangeText={setEditSchool} />
            <Field label="Class" value={editKlass} onChangeText={setEditKlass} />
            <Field label="Section" value={editSection} onChangeText={setEditSection} />
            <View style={{ flexDirection: 'row', gap: spacing.sm }}>
              <View style={{ flex: 1 }}>
                <PrimaryButton title={savingEdit ? 'Saving...' : 'Save'} onPress={saveEdit} disabled={savingEdit} />
              </View>
              <View style={{ flex: 1 }}>
                <SecondaryButton title="Cancel" onPress={cancelEdit} />
              </View>
            </View>
          </Card>
        ) : (
          <Card key={b.id}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              <View style={{ flex: 1, marginRight: spacing.sm }}>
                <Text style={{ fontWeight: '700', color: colors.text }}>{b.school}</Text>
                <Text style={{ color: colors.textMuted, fontSize: 12 }}>
                  {b.id} - {b.class} {b.section}
                </Text>
                <Text style={{ color: colors.textMuted, fontSize: 12 }}>
                  Geofence: {g ? `${g.school}${g.label ? ' - ' + g.label : ''}` : 'not linked'}
                </Text>
              </View>
              <View style={{ flexDirection: 'row', alignItems: 'flex-start', display: readOnly ? 'none' : 'flex' }}>
                <IconButton name="create-outline" color={colors.primary} label="Edit" onPress={() => startEdit(b)} />
                <IconButton
                  name="trash-outline"
                  color={colors.red}
                  label="Delete"
                  onPress={() =>
                    Alert.alert('Delete beneficiary', `Remove ${b.school} ${b.class}?`, [
                      { text: 'Cancel', style: 'cancel' },
                      { text: 'Delete', style: 'destructive', onPress: () => deleteRecord('beneficiaries', b.id).catch((e) => Alert.alert('Could not delete', e.message || 'Please try again.')) },
                    ])
                  }
                />
              </View>
            </View>
          </Card>
        );
      })}
      {!readOnly && <ImportFromExcel label="beneficiaries" table="beneficiaries" columnsHint="School, Class, Section" />}
    </ScrollView>
  );
}

function GeoTab() {
  const { db, addRecord, updateRecord, deleteRecord, nextId } = useData();
  const { currentUser } = useAuth();
  const readOnly = !canEditTable(currentUser?.role, 'geo'); // Programme Admin: view only
  const [school, setSchool] = useState('');
  const [label, setLabel] = useState('');
  const [lat, setLat] = useState('');
  const [lng, setLng] = useState('');
  const [radius, setRadius] = useState('150');
  const [saving, setSaving] = useState(false);
  const [locating, setLocating] = useState(false);
  const [showAdd, setShowAdd] = useState(false);

  const [editingId, setEditingId] = useState(null);
  const [editLabel, setEditLabel] = useState('');
  const [editLat, setEditLat] = useState('');
  const [editLng, setEditLng] = useState('');
  const [editRadius, setEditRadius] = useState('150');
  const [savingEdit, setSavingEdit] = useState(false);

  async function useCurrentLocation() {
    setLocating(true);
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== 'granted') {
        Alert.alert('Location permission needed', 'Enable location access to pick up your current position.');
        return;
      }
      const pos = await Location.getCurrentPositionAsync({});
      setLat(String(pos.coords.latitude));
      setLng(String(pos.coords.longitude));
    } catch (e) {
      Alert.alert('Could not get location', e.message || 'Please try again, or enter coordinates manually.');
    } finally {
      setLocating(false);
    }
  }

  // Note: the Add-geofence form opens in a popup. Tapping "+" fills in the
  // device's current location automatically (see onAdd below), so adding a
  // geofence from the actual site still needs no manual coordinate entry.

  async function useCurrentLocationForEdit() {
    setLocating(true);
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== 'granted') {
        Alert.alert('Location permission needed', 'Enable location access to pick up your current position.');
        return;
      }
      const pos = await Location.getCurrentPositionAsync({});
      setEditLat(String(pos.coords.latitude));
      setEditLng(String(pos.coords.longitude));
    } catch (e) {
      Alert.alert('Could not get location', e.message || 'Please try again, or enter coordinates manually.');
    } finally {
      setLocating(false);
    }
  }

  async function add() {
    if (!school || !lat || !lng) return Alert.alert('Missing fields', 'School, latitude and longitude are required.');
    setSaving(true);
    try {
      await addRecord('geo', {
        id: nextId('GEO', 'geo'),
        school,
        label,
        lat: Number(lat),
        lng: Number(lng),
        radiusMeters: Number(radius) || 150,
      });
      Alert.alert('Saved', 'Geofence added.', [{ text: 'OK', onPress: () => setShowAdd(false) }]);
      setSchool('');
      setLabel('');
      setLat('');
      setLng('');
    } catch (e) {
      Alert.alert('Could not add', e.message || 'Please try again.');
    } finally {
      setSaving(false);
    }
  }

  function startEdit(g) {
    setEditingId(g.id);
    setEditLabel(g.label || '');
    setEditLat(String(g.lat));
    setEditLng(String(g.lng));
    setEditRadius(String(g.radiusMeters));
  }

  function cancelEdit() {
    setEditingId(null);
  }

  async function saveEdit() {
    if (!editLat || !editLng) return Alert.alert('Missing fields', 'Latitude and longitude are required.');
    setSavingEdit(true);
    try {
      await updateRecord('geo', editingId, {
        label: editLabel,
        lat: Number(editLat),
        lng: Number(editLng),
        radiusMeters: Number(editRadius) || 150,
      });
      Alert.alert('Saved', 'Geofence updated.');
      setEditingId(null);
    } catch (e) {
      Alert.alert('Could not save', e.message || 'Please try again.');
    } finally {
      setSavingEdit(false);
    }
  }

  return (
    <ScrollView showsVerticalScrollIndicator={false}>
      <ListHeader
        title="Geofences"
        count={db.geo.length}
        onAdd={
          readOnly
            ? undefined
            : () => {
                setShowAdd(true);
                useCurrentLocation();
              }
        }
        addLabel="Add geofence"
      />

      <AddModal visible={showAdd} title="Add geofence" onClose={() => setShowAdd(false)}>
        <Text style={{ color: colors.textMuted, fontSize: 12, marginBottom: spacing.sm }}>
          A school can have more than one geofence -- e.g. different blocks.
          Use the label to tell them apart when assigning one to a beneficiary.
        </Text>
        <Field label="School" value={school} onChangeText={setSchool} placeholder="School name" />
        <Field label="Label (optional)" value={label} onChangeText={setLabel} placeholder="e.g. Block A" />
        <SecondaryButton
          title={locating ? 'Getting current location...' : 'Use current location'}
          onPress={useCurrentLocation}
          disabled={locating}
          style={{ marginBottom: spacing.md }}
        />
        <View style={{ flexDirection: 'row', gap: spacing.md }}>
          <View style={{ flex: 1 }}>
            <Field label="Latitude" value={lat} onChangeText={setLat} keyboardType="decimal-pad" placeholder="13.0343" />
          </View>
          <View style={{ flex: 1 }}>
            <Field label="Longitude" value={lng} onChangeText={setLng} keyboardType="decimal-pad" placeholder="80.2545" />
          </View>
        </View>
        <Field label="Radius (metres)" value={radius} onChangeText={setRadius} keyboardType="number-pad" />
        <PrimaryButton title={saving ? 'Saving...' : 'Add geofence'} onPress={add} disabled={saving} />
      </AddModal>

      {db.geo.map((g) =>
        editingId === g.id ? (
          <Card key={g.id}>
            <SectionLabel>Edit geofence -- {g.school}</SectionLabel>
            <Text style={{ color: colors.textMuted, fontSize: 12, marginBottom: spacing.sm }}>
              School name can't be changed here -- delete and re-add if it was mistyped.
            </Text>
            <Field label="Label (optional)" value={editLabel} onChangeText={setEditLabel} placeholder="e.g. Block A" />
            <SecondaryButton
              title={locating ? 'Getting current location...' : 'Use current location'}
              onPress={useCurrentLocationForEdit}
              disabled={locating}
              style={{ marginBottom: spacing.md }}
            />
            <View style={{ flexDirection: 'row', gap: spacing.md }}>
              <View style={{ flex: 1 }}>
                <Field label="Latitude" value={editLat} onChangeText={setEditLat} keyboardType="decimal-pad" />
              </View>
              <View style={{ flex: 1 }}>
                <Field label="Longitude" value={editLng} onChangeText={setEditLng} keyboardType="decimal-pad" />
              </View>
            </View>
            <Field label="Radius (metres)" value={editRadius} onChangeText={setEditRadius} keyboardType="number-pad" />
            <View style={{ flexDirection: 'row', gap: spacing.sm }}>
              <View style={{ flex: 1 }}>
                <PrimaryButton title={savingEdit ? 'Saving...' : 'Save'} onPress={saveEdit} disabled={savingEdit} />
              </View>
              <View style={{ flex: 1 }}>
                <SecondaryButton title="Cancel" onPress={cancelEdit} />
              </View>
            </View>
          </Card>
        ) : (
          <Card key={g.id}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              <View style={{ flex: 1, marginRight: spacing.sm }}>
                <Text style={{ fontWeight: '700', color: colors.text }}>
                  {g.school}{g.label ? ` -- ${g.label}` : ''}
                </Text>
                <Text style={{ color: colors.textMuted, fontSize: 12 }}>
                  {g.lat.toFixed(6)}, {g.lng.toFixed(6)} - {g.radiusMeters}m
                </Text>
              </View>
              <View style={{ flexDirection: 'row', alignItems: 'flex-start', display: readOnly ? 'none' : 'flex' }}>
                <IconButton name="create-outline" color={colors.primary} label="Edit" onPress={() => startEdit(g)} />
                <IconButton
                  name="trash-outline"
                  color={colors.red}
                  label="Delete"
                  onPress={() =>
                    Alert.alert('Delete geofence', `Remove ${g.school}${g.label ? ` (${g.label})` : ''}?`, [
                      { text: 'Cancel', style: 'cancel' },
                      { text: 'Delete', style: 'destructive', onPress: () => deleteRecord('geo', g.id) },
                    ])
                  }
                />
              </View>
            </View>
          </Card>
        )
      )}
      {!readOnly && <ImportFromExcel label="geo" table="geo" columnsHint="School, Label, Latitude, Longitude, Radius Meters" />}
    </ScrollView>
  );
}


// ---------------------------------------------------------------------------
// System Parameters -- one app-wide row stored in system_parameters.
// The backend exposes a dedicated Admin-only save endpoint because this
// table is intentionally not writable through the generic master CRUD API.
// ---------------------------------------------------------------------------
function normalizeSystemParameters(value) {
  const p = value || {};
  return {
    productType: p.productType ?? 'Education',
    orgName: p.orgName ?? 'Maitri Trust',
    maxNamedUsers: String(p.maxNamedUsers ?? 999),
    productValidityEnd: p.productValidityEnd || '',
    loginByEmail: p.loginByEmail ?? false,
    gpsOnBeneficiary: p.gpsOnBeneficiary ?? true,
    faceRecognitionEnabled: p.faceRecognitionEnabled ?? true,
    allowedUploadTypes: Array.isArray(p.allowedUploadTypes)
      ? p.allowedUploadTypes
      : ['photo', 'pdf', 'ppt'],
  };
}

function SystemParametersTab() {
  const { db, refresh } = useData();
  const [form, setForm] = useState(() => normalizeSystemParameters(db.systemParameters));
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);

  // Populate when the initial /api/db request completes. Do not overwrite
  // edits while the app's 15-second background refresh is running.
  useEffect(() => {
    if (!dirty && db.systemParameters) {
      setForm(normalizeSystemParameters(db.systemParameters));
    }
  }, [db.systemParameters, dirty]);

  function setValue(key, value) {
    setDirty(true);
    setForm((current) => ({ ...current, [key]: value }));
  }

  function toggleUploadType(type) {
    const current = form.allowedUploadTypes || [];
    const next = current.includes(type)
      ? current.filter((item) => item !== type)
      : [...current, type];
    setValue('allowedUploadTypes', next);
  }

  async function save() {
    const maxUsers = Number(form.maxNamedUsers);
    if (!Number.isInteger(maxUsers) || maxUsers < 1) {
      Alert.alert('Invalid user limit', 'Maximum named users must be a whole number greater than zero.');
      return;
    }
    if (!form.productType.trim()) {
      Alert.alert('Missing product type', 'Enter the product type.');
      return;
    }
    if (!form.orgName.trim()) {
      Alert.alert('Missing organisation name', 'Enter the organisation name.');
      return;
    }

    setSaving(true);
    try {
      await apiPost('/api/system-parameters', {
        productType: form.productType.trim(),
        orgName: form.orgName.trim(),
        maxNamedUsers: maxUsers,
        productValidityEnd: form.productValidityEnd || null,
        loginByEmail: Boolean(form.loginByEmail),
        gpsOnBeneficiary: Boolean(form.gpsOnBeneficiary),
        faceRecognitionEnabled: Boolean(form.faceRecognitionEnabled),
        allowedUploadTypes: form.allowedUploadTypes,
      });
      await refresh();
      setDirty(false);
      Alert.alert('Saved', 'System parameters have been updated.');
    } catch (e) {
      Alert.alert('Could not save', e.message || 'Please try again.');
    } finally {
      setSaving(false);
    }
  }

  function resetChanges() {
    setForm(normalizeSystemParameters(db.systemParameters));
    setDirty(false);
  }

  return (
    <ScrollView showsVerticalScrollIndicator={false}>
      <Text style={{ fontSize: 16, fontWeight: '700', color: colors.text, marginBottom: spacing.md }}>System Parameters</Text>
      <Card>
        <Text style={{ fontSize: 15, fontWeight: '700', color: colors.text, marginBottom: spacing.md }}>
          Product and organisation
        </Text>
        <Field
          label="Product type"
          value={form.productType}
          onChangeText={(value) => setValue('productType', value)}
          placeholder="e.g. Education"
        />
        <Field
          label="Organisation name"
          value={form.orgName}
          onChangeText={(value) => setValue('orgName', value)}
          placeholder="Organisation name"
        />
        <Field
          label="Maximum named users"
          value={form.maxNamedUsers}
          onChangeText={(value) => setValue('maxNamedUsers', value.replace(/[^0-9]/g, ''))}
          keyboardType="number-pad"
          placeholder="999"
        />
        <DateField
          label="Product validity end date"
          value={form.productValidityEnd}
          onChange={(value) => setValue('productValidityEnd', value)}
          placeholder="No expiry date set"
        />
        {form.productValidityEnd ? (
          <SecondaryButton
            title="Clear validity date"
            onPress={() => setValue('productValidityEnd', '')}
            style={{ marginBottom: spacing.md }}
          />
        ) : null}
      </Card>

      <Card>
        <Text style={{ fontSize: 15, fontWeight: '700', color: colors.text, marginBottom: spacing.sm }}>
          Login and attendance
        </Text>
        <SectionLabel>Allow login using email address</SectionLabel>
        <View style={{ flexDirection: 'row', gap: spacing.sm, marginBottom: spacing.md }}>
          <Chip label="Yes" active={form.loginByEmail === true} onPress={() => setValue('loginByEmail', true)} />
          <Chip label="No" active={form.loginByEmail === false} onPress={() => setValue('loginByEmail', false)} />
        </View>
        <SectionLabel>Enable GPS check for beneficiary attendance</SectionLabel>
        <View style={{ flexDirection: 'row', gap: spacing.sm, marginBottom: spacing.md }}>
          <Chip label="Yes" active={form.gpsOnBeneficiary === true} onPress={() => setValue('gpsOnBeneficiary', true)} />
          <Chip label="No" active={form.gpsOnBeneficiary === false} onPress={() => setValue('gpsOnBeneficiary', false)} />
        </View>
        <SectionLabel>Enable face recognition for attendance</SectionLabel>
        <View style={{ flexDirection: 'row', gap: spacing.sm }}>
          <Chip label="Yes" active={form.faceRecognitionEnabled === true} onPress={() => setValue('faceRecognitionEnabled', true)} />
          <Chip label="No" active={form.faceRecognitionEnabled === false} onPress={() => setValue('faceRecognitionEnabled', false)} />
        </View>
      </Card>

      <Card>
        <Text style={{ fontSize: 15, fontWeight: '700', color: colors.text, marginBottom: spacing.sm }}>
          Allowed upload types
        </Text>
        <Text style={{ color: colors.textMuted, fontSize: 12, marginBottom: spacing.md }}>
          Select the file types permitted by the system.
        </Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
          <Chip label="Photo" active={form.allowedUploadTypes.includes('photo')} onPress={() => toggleUploadType('photo')} />
          <Chip label="PDF" active={form.allowedUploadTypes.includes('pdf')} onPress={() => toggleUploadType('pdf')} />
          <Chip label="PPT" active={form.allowedUploadTypes.includes('ppt')} onPress={() => toggleUploadType('ppt')} />
        </View>
      </Card>

      <View style={{ flexDirection: 'row', gap: spacing.sm, marginBottom: spacing.lg }}>
        <View style={{ flex: 1 }}>
          <PrimaryButton title={saving ? 'Saving...' : 'Save parameters'} onPress={save} disabled={saving} />
        </View>
        <View style={{ flex: 1 }}>
          <SecondaryButton title="Discard changes" onPress={resetChanges} disabled={saving || !dirty} />
        </View>
      </View>
    </ScrollView>
  );
}

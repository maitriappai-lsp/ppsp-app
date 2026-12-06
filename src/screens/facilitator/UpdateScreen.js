// SCREEN (Facilitator): Update -- one place for the three lists a facilitator
// keeps for their OWN assigned beneficiary:
//
//   Students -- the student list
//   Books    -- the book stock at the beneficiary
//   Stock    -- the teaching-material stock at the beneficiary
//
// Each list can be added to one at a time (+) or in bulk with "Import from
// Excel" (rows already on the list are updated, new ones added), and edited,
// deleted and exported.
//
// The beneficiary is whichever one the facilitator is currently allocated to
// (Masters > Allocations, set by the Admin). The backend also refuses writes
// and imports for any other beneficiary, so this isn't only a screen rule.
//
// ADMINS use the same three lists from Masters (Update Students / Update Books /
// Update Stock) through <AdminUpdateTab/> at the bottom of this file: they pick
// a beneficiary first, then see and edit that beneficiary's list. The backend
// does not restrict admins to one beneficiary.
import React, { useMemo, useState } from 'react';
import { ScrollView, Text, View, Alert, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '../../context/AuthContext';
import { useData } from '../../data/store';
import { exportTable } from '../../utils/exportTable';
import { Screen, Card, Field, DateField, Select, PrimaryButton, SecondaryButton, SectionLabel } from '../../components/UI';
import { IconButton, ListHeader, AddModal, ImportFromExcel } from '../../components/MasterParts';
import MaterialPicker from '../../components/MaterialPicker';
import { colors, spacing } from '../../theme';

const SECTIONS = [
  { key: 'students', label: 'Students', icon: 'people-outline' },
  { key: 'books', label: 'Books', icon: 'book-outline' },
  { key: 'stock', label: 'Stock', icon: 'cube-outline' },
];

function benLabel(b) {
  return b ? `${b.school}${b.class ? ' - ' + b.class : ''}${b.section ? ' ' + b.section : ''}` : '--';
}

const materialText = (m) => (m ? `${m.name}${m.type ? ' (' + m.type + ')' : ''}` : '--');
const bookText = (b) => (b ? `${b.title}${b.language ? ' (' + b.language + ')' : ''}` : '--');

// The facilitator's current beneficiary, or null if they have no active allocation.
// An admin passes the beneficiary they picked (overrideId) instead.
function useMyBeneficiary(overrideId) {
  const { currentUser } = useAuth();
  const { db } = useData();
  const me = currentUser?.id;
  if (overrideId) {
    return { me, beneficiary: db.beneficiaries.find((b) => b.id === overrideId) || null };
  }
  const allocation = db.allocations.find((a) => a.active !== false && (a.resource1Id === me || a.resource2Id === me));
  const beneficiary = allocation ? db.beneficiaries.find((b) => b.id === allocation.beneficiaryId) : null;
  return { me, beneficiary };
}

function NotAssigned() {
  return (
    <Card>
      <Text style={{ color: colors.text, fontWeight: '700', marginBottom: spacing.xs }}>You aren't assigned to a beneficiary yet</Text>
      <Text style={{ color: colors.textMuted }}>Ask your admin to add you under Masters, Allocations. Then you can keep your lists here.</Text>
    </Card>
  );
}

// A-Z comparison that ignores capital letters and stray spaces.
function byText(a, b) {
  const x = String(a || '').trim().toLowerCase();
  const y = String(b || '').trim().toLowerCase();
  return x < y ? -1 : x > y ? 1 : 0;
}

function failed(title, e) {
  Alert.alert(title, e?.message || 'Please try again.');
}

function SaveCancel({ saving, onSave, onCancel }) {
  return (
    <View style={{ flexDirection: 'row', gap: spacing.sm }}>
      <View style={{ flex: 1 }}>
        <PrimaryButton title={saving ? 'Saving...' : 'Save'} onPress={onSave} disabled={saving} />
      </View>
      <View style={{ flex: 1 }}>
        <SecondaryButton title="Cancel" onPress={onCancel} />
      </View>
    </View>
  );
}

// ---------------------------------------------------------------------------
// Students
// ---------------------------------------------------------------------------

function StudentsSection({ beneficiaryId }) {
  const adminMode = !!beneficiaryId; // an admin viewing a beneficiary they picked
  const { db, addRecord, updateRecord, deleteRecord, nextId } = useData();
  const { me, beneficiary } = useMyBeneficiary(beneficiaryId);

  const [filter, setFilter] = useState('');
  const [showAdd, setShowAdd] = useState(false);
  const [saving, setSaving] = useState(false);

  const [name, setName] = useState('');
  const [joined, setJoined] = useState('');
  const [parentName, setParentName] = useState('');
  const [parentContact, setParentContact] = useState('');

  const [editingId, setEditingId] = useState(null);
  const [eName, setEName] = useState('');
  const [eJoined, setEJoined] = useState('');
  const [eParentName, setEParentName] = useState('');
  const [eParentContact, setEParentContact] = useState('');

  const students = useMemo(
    () =>
      db.studentMaster
        .filter((s) => beneficiary && s.beneficiaryId === beneficiary.id)
        .sort((a, b) => (a.name || '').localeCompare(b.name || '')),
    [db.studentMaster, beneficiary]
  );

  const shown = useMemo(() => {
    const q = filter.trim().toLowerCase();
    return students.filter((s) => !q || [s.name, s.parentName, s.parentContact].filter(Boolean).join(' ').toLowerCase().includes(q));
  }, [students, filter]);

  if (!beneficiary) return <NotAssigned />;

  const stamp = () => ({ updatedBy: me, updatedAt: new Date().toISOString() });

  async function reallyAdd() {
    setSaving(true);
    try {
      await addRecord('studentMaster', {
        id: nextId('STU', 'studentMaster'),
        beneficiaryId: beneficiary.id,
        name: name.trim(),
        joinedDate: joined,
        parentName: parentName.trim(),
        parentContact: parentContact.trim(),
        ...stamp(),
      });
      setName('');
      setJoined('');
      setParentName('');
      setParentContact('');
      setShowAdd(false);
    } catch (e) {
      failed('Could not add', e);
    } finally {
      setSaving(false);
    }
  }

  function add() {
    if (!name.trim()) return Alert.alert('Missing fields', 'Student name is required.');
    const twin = students.some((s) => (s.name || '').trim().toLowerCase() === name.trim().toLowerCase());
    if (!twin) return reallyAdd();
    Alert.alert('Same name already on your list', `${name.trim()} is already on the list. Add another student with the same name?`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Add anyway', onPress: reallyAdd },
    ]);
  }

  function startEdit(s) {
    setEditingId(s.id);
    setEName(s.name || '');
    setEJoined(s.joinedDate || '');
    setEParentName(s.parentName || '');
    setEParentContact(s.parentContact || '');
  }

  async function saveEdit() {
    if (!eName.trim()) return Alert.alert('Missing fields', 'Student name is required.');
    setSaving(true);
    try {
      await updateRecord('studentMaster', editingId, {
        name: eName.trim(),
        joinedDate: eJoined,
        parentName: eParentName.trim(),
        parentContact: eParentContact.trim(),
        ...stamp(),
      });
      setEditingId(null);
    } catch (e) {
      failed('Could not save', e);
    } finally {
      setSaving(false);
    }
  }

  function remove(s) {
    Alert.alert('Delete student', `Remove ${s.name}? They will also drop out of any DSR lines they were part of.`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => deleteRecord('studentMaster', s.id).catch((e) => failed('Could not delete', e)) },
    ]);
  }

  return (
    <View style={{ flex: 1 }}>
      <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
        {!adminMode && (
          <Card>
            <Text style={{ fontWeight: '700', color: colors.text }}>{benLabel(beneficiary)}</Text>
            <Text style={{ color: colors.textMuted, fontSize: 12 }}>Your assigned beneficiary</Text>
          </Card>
        )}

        <ListHeader title="Students" count={students.length} onAdd={() => setShowAdd(true)} addLabel="Add student" />
        <Field label="Filter" value={filter} onChangeText={setFilter} placeholder="Search by name or parent..." />

        <AddModal visible={showAdd} title="Add student" onClose={() => setShowAdd(false)}>
          <Field label="Student name" value={name} onChangeText={setName} placeholder="Full name" />
          <DateField label="Joined date (optional)" value={joined} onChange={setJoined} />
          <Field label="Parent name (optional)" value={parentName} onChangeText={setParentName} />
          <Field label="Parent contact (optional)" value={parentContact} onChangeText={setParentContact} keyboardType="phone-pad" />
          <PrimaryButton title={saving ? 'Saving...' : 'Add student'} onPress={add} disabled={saving} />
        </AddModal>

        {shown.length === 0 && (
          <Text style={{ color: colors.textMuted, marginBottom: spacing.md }}>
            {students.length === 0 ? 'No students on your list yet. Tap + to add one, or import a sheet below.' : 'No students match your filter.'}
          </Text>
        )}

        {shown.map((s) =>
          editingId === s.id ? (
            <Card key={s.id}>
              <SectionLabel>Edit student</SectionLabel>
              <Field label="Student name" value={eName} onChangeText={setEName} />
              <DateField label="Joined date (optional)" value={eJoined} onChange={setEJoined} />
              <Field label="Parent name (optional)" value={eParentName} onChangeText={setEParentName} />
              <Field label="Parent contact (optional)" value={eParentContact} onChangeText={setEParentContact} keyboardType="phone-pad" />
              <SaveCancel saving={saving} onSave={saveEdit} onCancel={() => setEditingId(null)} />
            </Card>
          ) : (
            <Card key={s.id}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                <View style={{ flex: 1, marginRight: spacing.sm }}>
                  <Text style={{ fontWeight: '700', color: colors.text }}>{s.name}</Text>
                  <Text style={{ color: colors.textMuted, fontSize: 12 }}>
                    Joined: {s.joinedDate || '--'}
                    {s.parentName ? ` - Parent: ${s.parentName}` : ''}
                    {s.parentContact ? ` (${s.parentContact})` : ''}
                  </Text>
                </View>
                <View style={{ flexDirection: 'row', alignItems: 'flex-start' }}>
                  <IconButton name="create-outline" color={colors.primary} label="Edit" onPress={() => startEdit(s)} />
                  <IconButton name="trash-outline" color={colors.red} label="Delete" onPress={() => remove(s)} />
                </View>
              </View>
            </Card>
          )
        )}

        {students.length > 0 && (
          <SecondaryButton
            title={`Export ${filter.trim() ? 'shown' : 'all'} students to Excel`}
            onPress={() => exportTable('studentMaster', shown.map((s) => s.id))}
            style={{ marginBottom: spacing.md }}
          />
        )}

        <ImportFromExcel
          label="students"
          table="studentMaster"
          columnsHint={
            adminMode
              ? 'Beneficiary ID (or School, Class, Section), Student Name, Joined Date (optional), Parent Name (optional), Parent Contact (optional), Student ID (optional). Each row goes to the beneficiary named in its own columns, not only the one picked above'
              : 'Student Name, Joined Date (optional), Parent Name (optional), Parent Contact (optional), Student ID (optional). Students are added to your own beneficiary'
          }
        />
      </ScrollView>
    </View>
  );
}

// ---------------------------------------------------------------------------
// Books and Stock -- the same list for two kinds of item: how many of each
// book / teaching material the beneficiary has, its status, and remarks. One
// row per item per beneficiary.
// ---------------------------------------------------------------------------

const KINDS = {
  books: {
    title: 'Books',
    dbKey: 'bookUpdate',
    itemField: 'bookId',
    idPrefix: 'BKU',
    importLabel: 'book stock',
    importHint:
      'Book ID (or Title, and Language if two books share a title), Qty, Status (optional), Remarks (optional). Books are added to your own beneficiary; ones already listed are updated',
    importHintAdmin:
      'Beneficiary ID, Book ID (or Title, and Language if two books share a title), Qty, Status (optional), Remarks (optional). Each row goes to the beneficiary named in its Beneficiary ID column, not only the one picked above; ones already listed are updated',
    emptyText: 'No books listed yet. Tap + to add one, or import a sheet below.',
    itemLabel: 'Book',
  },
  stock: {
    title: 'Stock',
    dbKey: 'stockUpdate',
    itemField: 'materialId',
    idPrefix: 'STK',
    importLabel: 'material stock',
    importHint:
      'Material ID (or Material Category, Material Name and Material Type), Qty, Status (optional), Remarks (optional). Stock is added to your own beneficiary; materials already listed are updated',
    importHintAdmin:
      'Beneficiary ID, Material ID (or Material Category, Material Name and Material Type), Qty, Status (optional), Remarks (optional). Each row goes to the beneficiary named in its Beneficiary ID column, not only the one picked above; materials already listed are updated',
    emptyText: 'No stock listed yet. Tap + to add a material, or import a sheet below.',
    itemLabel: 'Material',
  },
};

function StockSection({ kind, beneficiaryId }) {
  const adminMode = !!beneficiaryId; // an admin viewing a beneficiary they picked
  const cfg = KINDS[kind];
  const { db, addRecord, updateRecord, deleteRecord, nextId } = useData();
  const { me, beneficiary } = useMyBeneficiary(beneficiaryId);

  const [filter, setFilter] = useState('');
  const [showAdd, setShowAdd] = useState(false);
  const [saving, setSaving] = useState(false);
  const [open, setOpen] = useState({}); // group key (lower-case) -> expanded?

  const [itemId, setItemId] = useState('');
  const [qty, setQty] = useState('');
  const [status, setStatus] = useState('');
  const [remarks, setRemarks] = useState('');

  const [editingId, setEditingId] = useState(null);
  const [eQty, setEQty] = useState('');
  const [eStatus, setEStatus] = useState('');
  const [eRemarks, setERemarks] = useState('');

  const isStock = kind === 'stock';
  const nameOf = (id) => (isStock ? materialText(db.materialMaster.find((m) => m.id === id)) : bookText(db.bookMaster.find((b) => b.id === id)));
  const subOf = (id) => {
    if (isStock) return db.materialMaster.find((m) => m.id === id)?.category || '';
    const b = db.bookMaster.find((x) => x.id === id);
    return [b?.classification, b?.author].filter(Boolean).join(' - ');
  };

  const rows = useMemo(
    () =>
      db[cfg.dbKey]
        .filter((r) => beneficiary && r.beneficiaryId === beneficiary.id)
        .sort((a, b) => byText(nameOf(a[cfg.itemField]), nameOf(b[cfg.itemField]))),
    [db[cfg.dbKey], db.materialMaster, db.bookMaster, beneficiary] // eslint-disable-line react-hooks/exhaustive-deps
  );

  const shown = useMemo(() => {
    const q = filter.trim().toLowerCase();
    return rows.filter((r) => !q || [nameOf(r[cfg.itemField]), subOf(r[cfg.itemField]), r.status, r.remarks].filter(Boolean).join(' ').toLowerCase().includes(q));
  }, [rows, filter]); // eslint-disable-line react-hooks/exhaustive-deps

  // The list is shown grouped in collapsible bars, like the Masters tabs:
  // stock by material category, books by language.
  const searching = !!filter.trim();
  const groups = useMemo(() => {
    const groupOf = (r) =>
      (isStock ? db.materialMaster.find((m) => m.id === r.materialId)?.category : db.bookMaster.find((b) => b.id === r.bookId)?.language) || '';
    const emptyName = isStock ? '(no category)' : '(no language)';
    const totals = {};
    rows.forEach((r) => {
      const k = groupOf(r).trim().toLowerCase();
      totals[k] = (totals[k] || 0) + 1;
    });
    const map = {};
    shown.forEach((r) => {
      const label = groupOf(r).trim();
      const key = label.toLowerCase();
      const g = (map[key] = map[key] || { key, name: label || emptyName, items: [], total: totals[key] });
      g.items.push(r);
    });
    return Object.values(map).sort((a, b) => byText(a.name, b.name));
  }, [shown, rows, db.materialMaster, db.bookMaster, isStock]);

  const bookOptions = useMemo(
    () => db.bookMaster.slice().sort((a, b) => (a.title || '').localeCompare(b.title || '')).map((b) => ({ value: b.id, label: bookText(b) })),
    [db.bookMaster]
  );

  if (!beneficiary) return <NotAssigned />;

  const stamp = () => ({ lastUpdatedBy: me, lastUpdatedAt: new Date().toISOString() });
  const qtyOk = (v) => /^\d+$/.test(String(v).trim());

  async function add() {
    if (!itemId) return Alert.alert('Missing fields', `Choose the ${cfg.itemLabel.toLowerCase()}.`);
    if (!qtyOk(qty)) return Alert.alert('Check the quantity', 'Enter a whole number, 0 or more.');
    if (rows.some((r) => r[cfg.itemField] === itemId)) {
      return Alert.alert('Already on your list', `${nameOf(itemId)} is already listed. Edit that row to change its quantity.`);
    }
    setSaving(true);
    try {
      await addRecord(cfg.dbKey, {
        id: nextId(cfg.idPrefix, cfg.dbKey),
        beneficiaryId: beneficiary.id,
        [cfg.itemField]: itemId,
        qty: Number(qty),
        status: status.trim(),
        remarks: remarks.trim(),
        ...stamp(),
      });
      setItemId('');
      setQty('');
      setStatus('');
      setRemarks('');
      setShowAdd(false);
    } catch (e) {
      failed('Could not add', e);
    } finally {
      setSaving(false);
    }
  }

  function startEdit(r) {
    setEditingId(r.id);
    setEQty(String(r.qty ?? ''));
    setEStatus(r.status || '');
    setERemarks(r.remarks || '');
  }

  async function saveEdit() {
    if (!qtyOk(eQty)) return Alert.alert('Check the quantity', 'Enter a whole number, 0 or more.');
    setSaving(true);
    try {
      await updateRecord(cfg.dbKey, editingId, { qty: Number(eQty), status: eStatus.trim(), remarks: eRemarks.trim(), ...stamp() });
      setEditingId(null);
    } catch (e) {
      failed('Could not save', e);
    } finally {
      setSaving(false);
    }
  }

  function remove(r) {
    Alert.alert(`Remove from ${cfg.title.toLowerCase()}`, `Remove ${nameOf(r[cfg.itemField])} from your list?`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Remove', style: 'destructive', onPress: () => deleteRecord(cfg.dbKey, r.id).catch((e) => failed('Could not remove', e)) },
    ]);
  }

  const rowStyle = { paddingVertical: spacing.sm, paddingHorizontal: spacing.md, borderTopWidth: 1, borderTopColor: colors.border };

  // One row (or its inline edit form). A plain function, not a component, so
  // typing in the edit boxes doesn't remount it and drop focus. `grouped` rows
  // sit inside a group bar, so they're plain rows rather than cards.
  function renderRow(r, grouped) {
    const Wrap = grouped ? View : Card;
    const wrapProps = grouped ? { style: rowStyle } : {};
    if (editingId === r.id) {
      return (
        <Wrap key={r.id} {...wrapProps}>
          <SectionLabel>Edit {nameOf(r[cfg.itemField])}</SectionLabel>
          <Field label="Quantity" value={eQty} onChangeText={(v) => setEQty(v.replace(/[^0-9]/g, ''))} keyboardType="number-pad" />
          <Field label="Status (optional)" value={eStatus} onChangeText={setEStatus} placeholder="e.g. Good, Damaged, Missing" />
          <Field label="Remarks (optional)" value={eRemarks} onChangeText={setERemarks} multiline />
          <SaveCancel saving={saving} onSave={saveEdit} onCancel={() => setEditingId(null)} />
        </Wrap>
      );
    }
    return (
      <Wrap key={r.id} {...wrapProps}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
          <View style={{ flex: 1, marginRight: spacing.sm }}>
            <Text style={{ fontWeight: '700', color: colors.text }}>{nameOf(r[cfg.itemField])}</Text>
            {!(grouped && isStock) && subOf(r[cfg.itemField]) ? <Text style={{ color: colors.textMuted, fontSize: 12 }}>{subOf(r[cfg.itemField])}</Text> : null}
            <Text style={{ color: colors.text, fontSize: 12 }}>
              Qty: {r.qty}
              {r.status ? ` - ${r.status}` : ''}
            </Text>
            {r.remarks ? <Text style={{ color: colors.textMuted, fontSize: 12 }}>{r.remarks}</Text> : null}
            {r.lastUpdatedAt ? <Text style={{ color: colors.textMuted, fontSize: 11 }}>Updated {String(r.lastUpdatedAt).slice(0, 10)}</Text> : null}
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'flex-start' }}>
            <IconButton name="create-outline" color={colors.primary} label="Edit" onPress={() => startEdit(r)} />
            <IconButton name="trash-outline" color={colors.red} label="Remove" onPress={() => remove(r)} />
          </View>
        </View>
      </Wrap>
    );
  }

  return (
    <View style={{ flex: 1 }}>
      <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
        {!adminMode && (
          <Card>
            <Text style={{ fontWeight: '700', color: colors.text }}>{benLabel(beneficiary)}</Text>
            <Text style={{ color: colors.textMuted, fontSize: 12 }}>Your assigned beneficiary</Text>
          </Card>
        )}

        <ListHeader title={cfg.title} count={shown.length} onAdd={() => setShowAdd(true)} addLabel={`Add ${cfg.itemLabel.toLowerCase()}`} />
        <Field label="Filter" value={filter} onChangeText={setFilter} placeholder={isStock ? 'Search by category, name, status or remarks...' : 'Search by language, title, status or remarks...'} />

        {groups.length > 1 && !searching && (
          <View style={{ flexDirection: 'row', justifyContent: 'flex-end', marginBottom: spacing.sm }}>
            <TouchableOpacity onPress={() => setOpen(Object.fromEntries(groups.map((g) => [g.key, true])))}>
              <Text style={{ color: colors.primary, fontWeight: '700', fontSize: 12 }}>Expand all</Text>
            </TouchableOpacity>
            <Text style={{ color: colors.textMuted, fontSize: 12 }}>{'   |   '}</Text>
            <TouchableOpacity onPress={() => setOpen({})}>
              <Text style={{ color: colors.primary, fontWeight: '700', fontSize: 12 }}>Collapse all</Text>
            </TouchableOpacity>
          </View>
        )}

        <AddModal visible={showAdd} title={`Add ${cfg.itemLabel.toLowerCase()}`} onClose={() => setShowAdd(false)}>
          <SectionLabel>{cfg.itemLabel}</SectionLabel>
          {isStock ? (
            <MaterialPicker materials={db.materialMaster} value={itemId} onSelect={setItemId} placeholder="Choose material..." />
          ) : (
            <Select value={itemId} onSelect={setItemId} options={bookOptions} placeholder="Choose book..." />
          )}
          <Field label="Quantity" value={qty} onChangeText={(v) => setQty(v.replace(/[^0-9]/g, ''))} keyboardType="number-pad" />
          <Field label="Status (optional)" value={status} onChangeText={setStatus} placeholder="e.g. Good, Damaged, Missing" />
          <Field label="Remarks (optional)" value={remarks} onChangeText={setRemarks} multiline />
          <PrimaryButton title={saving ? 'Saving...' : `Add ${cfg.itemLabel.toLowerCase()}`} onPress={add} disabled={saving} />
        </AddModal>

        {shown.length === 0 && (
          <Text style={{ color: colors.textMuted, marginBottom: spacing.md }}>
            {rows.length === 0 ? cfg.emptyText : 'Nothing matches your filter.'}
          </Text>
        )}

        {groups.map((g) => {
              const isOpen = searching || !!open[g.key];
              const word = isStock ? 'item' : 'book';
              const countText = searching && g.items.length !== g.total ? `${g.items.length} of ${g.total} ${word}s` : `${g.items.length} ${word}${g.items.length === 1 ? '' : 's'}`;
              return (
                <Card key={g.key || 'none'} style={{ padding: 0, overflow: 'hidden' }}>
                  <TouchableOpacity
                    onPress={() => (searching ? null : setOpen((prev) => ({ ...prev, [g.key]: !isOpen })))}
                    style={{ flexDirection: 'row', alignItems: 'center', padding: spacing.md, backgroundColor: colors.chipBg }}
                  >
                    <Ionicons name={isOpen ? 'chevron-down' : 'chevron-forward'} size={18} color={colors.primary} />
                    <View style={{ flex: 1, marginLeft: spacing.sm }}>
                      <Text style={{ fontWeight: '800', color: colors.text }}>{g.name}</Text>
                      <Text style={{ color: colors.textMuted, fontSize: 11 }}>{countText}</Text>
                    </View>
                  </TouchableOpacity>
                  {isOpen && g.items.map((r) => renderRow(r, true))}
                </Card>
              );
          })}

        {rows.length > 0 && (
          <SecondaryButton
            title={`Export ${filter.trim() ? 'shown' : 'all'} ${cfg.title.toLowerCase()} to Excel`}
            onPress={() => exportTable(cfg.dbKey, shown.map((r) => r.id))}
            style={{ marginBottom: spacing.md }}
          />
        )}

        <ImportFromExcel label={cfg.importLabel} table={cfg.dbKey} columnsHint={adminMode ? cfg.importHintAdmin : cfg.importHint} />
      </ScrollView>
    </View>
  );
}

// ---------------------------------------------------------------------------

export default function UpdateScreen() {
  const [section, setSection] = useState('students');

  return (
    <Screen>
      <Text style={{ fontSize: 20, fontWeight: '800', color: colors.text, marginBottom: spacing.md }}>Update</Text>

      <View style={{ flexDirection: 'row', marginBottom: spacing.md }}>
        {SECTIONS.map((s, idx) => {
          const on = s.key === section;
          return (
            <TouchableOpacity
              key={s.key}
              onPress={() => setSection(s.key)}
              style={{
                flex: 1,
                height: 58,
                marginRight: idx < SECTIONS.length - 1 ? spacing.sm : 0,
                borderRadius: 12,
                borderWidth: 1,
                borderColor: on ? colors.primary : colors.border,
                backgroundColor: on ? colors.primary : colors.chipBg,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Ionicons name={s.icon} size={22} color={on ? '#fff' : colors.primary} />
              <Text style={{ fontSize: 12, fontWeight: '700', marginTop: 2, color: on ? '#fff' : colors.text }}>{s.label}</Text>
            </TouchableOpacity>
          );
        })}
      </View>

      {section === 'students' && <StudentsSection />}
      {section === 'books' && <StockSection kind="books" />}
      {section === 'stock' && <StockSection kind="stock" />}
    </Screen>
  );
}

// ---------------------------------------------------------------------------
// For admins (Masters > Update Students / Update Books / Update Stock): the same
// list as above, for whichever beneficiary the admin picks. The picked
// beneficiary is held by the caller so it stays put when switching between the
// three tabs. section: 'students' | 'books' | 'stock'.
// ---------------------------------------------------------------------------
export function AdminUpdateTab({ section, beneficiaryId, onBeneficiaryChange }) {
  const { db } = useData();
  const options = useMemo(
    () =>
      db.beneficiaries
        .map((b) => ({ value: b.id, label: benLabel(b) }))
        .sort((a, b) => a.label.trim().toLowerCase().localeCompare(b.label.trim().toLowerCase())),
    [db.beneficiaries]
  );
  const chosen = beneficiaryId && db.beneficiaries.some((b) => b.id === beneficiaryId) ? beneficiaryId : '';
  const what = section === 'students' ? 'students' : section === 'books' ? 'book stock' : 'material stock';

  return (
    <View style={{ flex: 1 }}>
      <Select label="Beneficiary" value={chosen} onSelect={onBeneficiaryChange} options={options} placeholder="Choose a beneficiary..." />
      {!chosen ? (
        <Card>
          <Text style={{ color: colors.textMuted }}>Choose a beneficiary above to see and update its {what}.</Text>
        </Card>
      ) : section === 'students' ? (
        <StudentsSection key={chosen} beneficiaryId={chosen} />
      ) : (
        <StockSection key={`${section}-${chosen}`} kind={section} beneficiaryId={chosen} />
      )}
    </View>
  );
}

// SCREEN (Admin): Search.
//
// A generic search/view/export/delete tool across the app's data, in two
// groups so it stays easy to find things:
//
//   Masters                    Geo, Beneficiaries, Resources, Allocations,
//                              Uploads, Content, Students, Materials, Books,
//                              Audit Checklist
//   Beneficiary / Transactions Attendance, Material stock, Book stock,
//                              DSR (with its lines), Audits (with its lines)
//
// The two big buttons at the top switch group; the chips under them switch
// table within the group. A DSR or an Audit is ONE row whose header can be
// opened to show its details and, underneath, its lines (the materials used,
// or the checklist answers) -- the lines are not a separate tab. Exporting a
// DSR / audit includes its lines as a second sheet, and deleting it removes
// its lines too.
//
// Each tab has: a free-text search across every field of that table
// (including resolved names for linked records, e.g. searching a
// facilitator's name finds their attendance rows, not just their own
// Resources row); a From/To date range filter, shown only for tables that
// actually have a meaningful date field; and a checkbox-style multi-select
// over the results.
//
// Export and Delete both follow the same rule: if any rows are ticked, the
// action applies to exactly those rows. If none are ticked, it applies to
// every row currently showing -- i.e. after the search, beneficiary and date
// filters -- and is confirmed with an exact count before anything happens.
//
// All the data this screen searches is already loaded client-side (the
// whole `db` from data/store.js), so filtering itself needs no network
// calls. Only Export (GET /api/export/table/:table) and Delete (the
// existing generic DELETE /api/:table/:id, one call per row) touch the
// network.
import React, { useMemo, useState } from 'react';
import { ScrollView, View, Text, TouchableOpacity, Alert, ActivityIndicator, FlatList, Modal } from 'react-native';
import * as FileSystem from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { Ionicons } from '@expo/vector-icons';
import { useData } from '../../data/store';
import { useAuth } from '../../context/AuthContext';
import { canDeleteFrom, isProgrammeAdmin } from '../../utils/roles';
import { apiGet } from '../../data/api';
import { Screen, Card, Chip, Field, Select, DateField, PrimaryButton, SecondaryButton } from '../../components/UI';
import { colors, spacing } from '../../theme';

// ---- Small shared label resolvers (FK id -> readable text) -----------------

function resourceName(db, id) {
  return db.resources.find((r) => r.id === id)?.name || (id ? `(unknown: ${id})` : '--');
}
function beneficiaryLabel(db, id) {
  const b = db.beneficiaries.find((x) => x.id === id);
  if (!b) return id ? `(unknown: ${id})` : '--';
  return `${b.school}${b.class ? ' - ' + b.class : ''}${b.section ? ' ' + b.section : ''}`;
}
function geoLabel(db, id) {
  const g = db.geo.find((x) => x.id === id);
  if (!g) return id ? `(unknown: ${id})` : '--';
  return `${g.school}${g.label ? ' - ' + g.label : ''}`;
}
function materialFull(db, id) {
  const m = (db.materialMaster || []).find((x) => x.id === id);
  return m ? [m.category, m.name, m.type, (m.activities || []).join(' ')].filter(Boolean).join(' ') : '';
}
function materialLabel(db, id) {
  const m = (db.materialMaster || []).find((x) => x.id === id);
  if (!m) return id ? `(unknown: ${id})` : '--';
  return `${m.name}${m.type ? ' (' + m.type + ')' : ''}`;
}
function bookLabel(db, id) {
  const b = (db.bookMaster || []).find((x) => x.id === id);
  return b ? b.title : id ? `(unknown: ${id})` : '--';
}
function studentLabel(db, id) {
  const s = (db.studentMaster || []).find((x) => x.id === id);
  return s ? s.name : id ? `(unknown: ${id})` : '--';
}
function auditCategoryLabel(db, no) {
  const c = (db.auditCategories || []).find((x) => x.id === no);
  return c ? `${c.id} ${c.description}` : no || '--';
}

// Generic "camelCaseKey" -> "Camel Case Key" for the detail view, so every
// field is shown even for ones no table config specifically labels.
function friendlyKey(key) {
  const spaced = key.replace(/([A-Z])/g, ' $1').trim();
  const words = spaced.split(' ').map((w) => (w.toLowerCase() === 'id' ? 'ID' : w[0].toUpperCase() + w.slice(1)));
  return words.join(' ');
}

// Fields every table's detail view skips resolving to an FK label (shown
// raw instead), and fields hidden entirely (internal/sensitive/redundant).
const FK_RESOLVERS = {
  beneficiaryId: beneficiaryLabel,
  facilitatorId: resourceName,
  assistantId: resourceName,
  resourceId: resourceName,
  loggedBy: resourceName,
  overriddenBy: resourceName,
  uploadedBy: resourceName,
  geoId: geoLabel,
  // PPSP
  resource1Id: resourceName,
  resource2Id: resourceName,
  facilitator1Id: resourceName,
  facilitator2Id: resourceName,
  updatedBy: resourceName,
  grantedBy: resourceName,
  auditorId: resourceName,
  lastUpdatedBy: resourceName,
  materialId: materialLabel,
  bookId: bookLabel,
  studentId: studentLabel,
  categoryNo: auditCategoryLabel,
};
const HIDDEN_DETAIL_FIELDS = new Set(['passwordHash', 'attendanceId']);

function renderDetailValue(key, value, db) {
  if (value === null || value === undefined || value === '') return '--';
  const resolver = FK_RESOLVERS[key];
  if (resolver) return resolver(db, value);
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (key === 'eplMaterialsUsed' && Array.isArray(value)) return value.length ? value.map((id) => materialLabel(db, id)).join(', ') : '--';
  if (Array.isArray(value)) return value.length ? value.join(', ') : '--';
  return String(value);
}

// ---- DSR / audit lines ------------------------------------------------------

function dsrLines(db, dsrId) {
  return (db.dsrDetail || []).filter((l) => l.dsrId === dsrId);
}
function lineStudentNames(db, lineId) {
  return (db.dsrDetailStudents || [])
    .filter((x) => x.dsrDetailId === lineId)
    .map((x) => studentLabel(db, x.studentId));
}
function auditLines(db, auditId) {
  const order = (no) => (db.auditCategories || []).find((c) => c.id === no)?.sortOrder ?? 0;
  return (db.auditDetail || [])
    .filter((l) => l.auditId === auditId)
    .sort((a, b) => order(a.categoryNo) - order(b.categoryNo));
}
const FLAG_LABELS = { Y: 'Yes', N: 'No', NA: 'Not applicable', UN: 'Unknown to me' };

const lineBox = { paddingVertical: 4, borderBottomWidth: 1, borderBottomColor: colors.border };

// ---- The two groups --------------------------------------------------------
// `tables` are TABLE_CONFIGS keys, in the order their chips appear.
const GROUPS = [
  {
    key: 'masters',
    label: 'Masters',
    icon: 'library-outline',
    tables: ['geo', 'beneficiaries', 'resources', 'allocations', 'uploads', 'content', 'studentMaster', 'materialMaster', 'bookMaster', 'auditCategories'],
  },
  {
    key: 'transactions',
    label: 'Beneficiary / Transactions',
    icon: 'swap-horizontal-outline',
    tables: ['attendance', 'stockUpdate', 'bookUpdate', 'dsr', 'audits', 'dsrOverrides', 'leaveRequests'],
  },
];

// ---- Per-table configuration ----------------------------------------------
// dbKey: the key in `db` (and the generic table name the API expects).
// dateField: which field a From/To filter applies to -- null hides the
// date-range controls for that tab entirely.
// searchText: every value worth matching against, including resolved FK
// labels (so e.g. a facilitator's name finds their attendance rows).
// summary: the one-line list-row text.

const TABLE_CONFIGS = [
  {
    key: 'geo',
    dbKey: 'geo',
    label: 'Geo',
    dateField: null,
    searchText: (r) => [r.school, r.label, r.radiusMeters, r.lat, r.lng].filter(Boolean).join(' '),
    summary: (r) => `${r.school}${r.label ? ' - ' + r.label : ''} \u00b7 ${r.radiusMeters}m radius`,
  },
  {
    key: 'attendance',
    dbKey: 'attendance',
    label: 'Attendance',
    dateField: 'date',
    searchText: (r, db) =>
      [beneficiaryLabel(db, r.beneficiaryId), resourceName(db, r.facilitatorId), r.date, r.timeIn, r.timeOut, r.overrideReason]
        .filter(Boolean)
        .join(' '),
    summary: (r, db) =>
      `${beneficiaryLabel(db, r.beneficiaryId)} \u00b7 ${resourceName(db, r.facilitatorId)} \u00b7 ${r.date} \u00b7 ${r.timeIn || '--'}-${r.timeOut || '--'}`,
  },
  {
    key: 'resources',
    dbKey: 'resources',
    label: 'Resources',
    dateField: 'contractStart',
    searchText: (r) => [r.name, r.phone, r.email, r.address, r.type, r.role, r.bloodGroup, r.emergencyContact].filter(Boolean).join(' '),
    summary: (r) => `${r.name} \u00b7 ${r.role || '--'} \u00b7 ${r.phone || '--'}${r.active === false ? ' \u00b7 Inactive' : ''}`,
  },
  {
    key: 'beneficiaries',
    dbKey: 'beneficiaries',
    label: 'Beneficiaries',
    dateField: null,
    searchText: (r, db) => [r.school, r.class, r.section, geoLabel(db, r.geoId)].filter(Boolean).join(' '),
    summary: (r) => `${r.school}${r.class ? ' \u00b7 ' + r.class : ''}${r.section ? ' ' + r.section : ''}`,
  },
  {
    key: 'uploads',
    dbKey: 'uploads',
    label: 'Uploads',
    dateField: 'date',
    searchText: (r, db) =>
      [r.fileName, r.description, beneficiaryLabel(db, r.beneficiaryId), resourceName(db, r.facilitatorId), materialFull(db, r.materialId), r.date]
        .filter(Boolean)
        .join(' '),
    summary: (r, db) =>
      `${r.fileName} \u00b7 ${beneficiaryLabel(db, r.beneficiaryId)} \u00b7 ${r.date}${r.materialId ? ' \u00b7 ' + materialLabel(db, r.materialId) : ''}`,
  },
  {
    key: 'content',
    dbKey: 'content',
    label: 'Content',
    dateField: 'date',
    searchText: (r, db) =>
      [r.fileName || r.title, r.fileType, r.activity, r.remarks, materialFull(db, r.materialId), resourceName(db, r.uploadedBy), r.date].filter(Boolean).join(' '),
    summary: (r, db) =>
      `${r.fileName || r.title || r.id} \u00b7 ${r.fileType || '--'}${r.activity ? ' \u00b7 ' + r.activity : ''} \u00b7 ${r.materialId ? materialLabel(db, r.materialId) : 'no material'}`,
  },
  // ---- PPSP tables ----
  {
    key: 'allocations',
    dbKey: 'allocations',
    label: 'Allocations',
    dateField: 'fromDate',
    searchText: (r, db) =>
      [
        beneficiaryLabel(db, r.beneficiaryId),
        resourceName(db, r.resource1Id),
        r.resource2Id && resourceName(db, r.resource2Id),
        r.fromDate,
        r.active === false ? 'inactive' : 'active',
        r.updateRemarks,
      ]
        .filter(Boolean)
        .join(' '),
    summary: (r, db) =>
      `${beneficiaryLabel(db, r.beneficiaryId)} \u00b7 ${resourceName(db, r.resource1Id)}${r.resource2Id ? ' + ' + resourceName(db, r.resource2Id) : ''}${r.active === false ? ' \u00b7 Inactive' : ''}`,
  },
  {
    key: 'studentMaster',
    dbKey: 'studentMaster',
    label: 'Students',
    dateField: 'joinedDate',
    searchText: (r, db) => [r.id, r.name, r.parentName, r.parentContact, beneficiaryLabel(db, r.beneficiaryId)].filter(Boolean).join(' '),
    summary: (r, db) => `${r.name} \u00b7 ${beneficiaryLabel(db, r.beneficiaryId)}`,
  },
  {
    key: 'materialMaster',
    dbKey: 'materialMaster',
    label: 'Materials',
    dateField: null,
    searchText: (r) => [r.id, r.category, r.name, r.type, (r.activities || []).join(' ')].filter(Boolean).join(' '),
    summary: (r) => `${r.category} \u00b7 ${r.name}${r.type ? ' (' + r.type + ')' : ''}`,
  },
  {
    key: 'bookMaster',
    dbKey: 'bookMaster',
    label: 'Books',
    dateField: null,
    searchText: (r) => [r.id, r.title, r.language, r.classification, r.author].filter(Boolean).join(' '),
    summary: (r) => `${r.title}${r.language ? ' \u00b7 ' + r.language : ''}${r.classification ? ' \u00b7 ' + r.classification : ''}`,
  },
  {
    key: 'stockUpdate',
    dbKey: 'stockUpdate',
    label: 'Material stock',
    dateField: 'lastUpdatedAt',
    searchText: (r, db) =>
      [beneficiaryLabel(db, r.beneficiaryId), materialLabel(db, r.materialId), r.qty, r.status, r.remarks, resourceName(db, r.lastUpdatedBy)]
        .filter(Boolean)
        .join(' '),
    summary: (r, db) => `${beneficiaryLabel(db, r.beneficiaryId)} \u00b7 ${materialLabel(db, r.materialId)} \u00b7 Qty ${r.qty}${r.status ? ' \u00b7 ' + r.status : ''}`,
  },
  {
    key: 'bookUpdate',
    dbKey: 'bookUpdate',
    label: 'Book stock',
    dateField: 'lastUpdatedAt',
    searchText: (r, db) =>
      [beneficiaryLabel(db, r.beneficiaryId), bookLabel(db, r.bookId), r.qty, r.status, r.remarks, resourceName(db, r.lastUpdatedBy)]
        .filter(Boolean)
        .join(' '),
    summary: (r, db) => `${beneficiaryLabel(db, r.beneficiaryId)} \u00b7 ${bookLabel(db, r.bookId)} \u00b7 Qty ${r.qty}${r.status ? ' \u00b7 ' + r.status : ''}`,
  },
  {
    key: 'dsr',
    dbKey: 'dsr',
    label: 'DSR',
    dateField: 'dsrDate',
    searchText: (r, db) =>
      [
        resourceName(db, r.resourceId),
        beneficiaryLabel(db, r.beneficiaryId),
        r.dsrDate,
        r.status,
        r.stockRag,
        r.bookRag,
        r.overallRag,
        (r.circleTimeActivities || []).join(' '),
        ...(r.eplMaterialsUsed || []).map((id) => materialLabel(db, id)),
        r.stockRemarks,
        r.remarks,
        // so searching a material, activity or student finds the DSR they appear in
        ...dsrLines(db, r.id).flatMap((l) => [materialFull(db, l.materialId), l.materialActivity, ...lineStudentNames(db, l.id)]),
      ]
        .filter(Boolean)
        .join(' '),
    summary: (r, db) =>
      `${resourceName(db, r.resourceId)} \u00b7 ${beneficiaryLabel(db, r.beneficiaryId)} \u00b7 ${r.dsrDate} \u00b7 ${r.status} \u00b7 ${dsrLines(db, r.id).length} line(s)`,
    lines: {
      label: 'Materials used',
      defaultOpen: true,
      rows: (item, db) => dsrLines(db, item.id),
      render: (l, db) => {
        const names = lineStudentNames(db, l.id);
        return (
          <View key={l.id} style={lineBox}>
            <Text style={{ color: colors.text, fontSize: 12, fontWeight: '600' }}>
              {materialLabel(db, l.materialId)}
              {l.materialActivity ? ` \u00b7 ${l.materialActivity}` : ''} {'\u00b7'} {l.sessionPeriod === 'M' ? 'Morning' : 'Afternoon'}
            </Text>
            <Text style={{ color: colors.textMuted, fontSize: 12 }}>Students: {names.length ? names.join(', ') : '--'}</Text>
          </View>
        );
      },
    },
  },
  {
    key: 'leaveRequests',
    dbKey: 'leaveRequests',
    label: 'Leave & permission',
    dateField: null,
    // a leave is dated by its from-date, a permission by its date
    dateOf: (r) => r.leaveFrom || r.permissionDate || '',
    searchText: (r, db) =>
      [resourceName(db, r.resourceId), r.requestType, r.status, r.reason, r.adminRemarks, r.leaveFrom, r.leaveTo, r.permissionDate, resourceName(db, r.updatedBy)]
        .filter(Boolean)
        .join(' '),
    summary: (r, db) =>
      `${resourceName(db, r.resourceId)} \u00b7 ${r.requestType === 'Leave' ? `Leave ${r.leaveFrom} to ${r.leaveTo}` : `Permission ${r.permissionDate} ${r.permissionFrom}-${r.permissionTo}`} \u00b7 ${r.status}`,
  },
  {
    key: 'dsrOverrides',
    dbKey: 'dsrOverrides',
    label: 'DSR approvals',
    dateField: 'dsrDate',
    searchText: (r, db) =>
      [resourceName(db, r.resourceId), beneficiaryLabel(db, r.beneficiaryId), r.dsrDate, r.reason, r.active === false ? 'inactive' : 'active', resourceName(db, r.grantedBy)]
        .filter(Boolean)
        .join(' '),
    summary: (r, db) =>
      `${resourceName(db, r.resourceId)} \u00b7 ${beneficiaryLabel(db, r.beneficiaryId)} \u00b7 ${r.dsrDate}${r.active === false ? ' \u00b7 Inactive' : ''}`,
  },
  {
    key: 'audits',
    dbKey: 'audits',
    label: 'Audits',
    dateField: 'auditDate',
    searchText: (r, db) =>
      [
        beneficiaryLabel(db, r.beneficiaryId),
        resourceName(db, r.facilitator1Id),
        r.facilitator2Id && resourceName(db, r.facilitator2Id),
        r.auditorId && resourceName(db, r.auditorId),
        r.auditDate,
        `visit ${r.visitNumber}`,
        r.status,
        r.visitRemarks,
        // so searching a checklist wording or a remark finds the audit it belongs to
        ...auditLines(db, r.id).flatMap((l) => [auditCategoryLabel(db, l.categoryNo), l.remarks]),
      ]
        .filter(Boolean)
        .join(' '),
    summary: (r, db) =>
      `${beneficiaryLabel(db, r.beneficiaryId)} \u00b7 Visit ${r.visitNumber} \u00b7 ${r.auditDate} \u00b7 ${r.status} \u00b7 ${auditLines(db, r.id).length} line(s)`,
    lines: {
      label: 'Checklist answers',
      defaultOpen: false, // an audit can have 40+ lines
      rows: (item, db) => auditLines(db, item.id),
      render: (l, db) => (
        <View key={l.id} style={lineBox}>
          <Text style={{ color: colors.text, fontSize: 12, fontWeight: '600' }}>{auditCategoryLabel(db, l.categoryNo)}</Text>
          <Text style={{ color: colors.textMuted, fontSize: 12 }}>
            {l.statusFlag ? FLAG_LABELS[l.statusFlag] || l.statusFlag : 'Not answered'}
            {l.rating ? ` \u00b7 Rating ${l.rating}` : ''}
            {l.remarks ? ` \u00b7 ${l.remarks}` : ''}
          </Text>
        </View>
      ),
    },
  },
  {
    key: 'auditCategories',
    dbKey: 'auditCategories',
    label: 'Audit Checklist',
    dateField: null,
    searchText: (r) => [r.id, r.description, r.active === false ? 'inactive' : 'active'].filter(Boolean).join(' '),
    summary: (r) => `${r.id} \u00b7 ${r.description}${r.active === false ? ' \u00b7 Inactive' : ''}`,
  },
];

// ---- Table columns ----------------------------------------------------------
// Each tab is shown as a table: one row per record, one column per entry
// below (label, width in px, and how to get the cell text). The table scrolls
// sideways when its columns are wider than the screen. Tapping a row opens the
// full record (every field, plus a DSR's / audit's lines) in a pop-up.
const t = (v) => (v === null || v === undefined || v === '' ? '--' : String(v));
const d10 = (v) => (v ? String(v).slice(0, 10) : '--');
const activeText = (r) => (r.active === false ? 'Inactive' : 'Active');

const COLUMNS = {
  geo: [
    { label: 'School', w: 170, get: (r) => t(r.school) },
    { label: 'Label', w: 140, get: (r) => t(r.label) },
    { label: 'Radius (m)', w: 80, get: (r) => t(r.radiusMeters) },
    { label: 'Lat', w: 90, get: (r) => t(r.lat) },
    { label: 'Lng', w: 90, get: (r) => t(r.lng) },
  ],
  beneficiaries: [
    { label: 'School', w: 190, get: (r) => t(r.school) },
    { label: 'Class', w: 70, get: (r) => t(r.class) },
    { label: 'Section', w: 70, get: (r) => t(r.section) },
    { label: 'Geo', w: 170, get: (r, db) => geoLabel(db, r.geoId) },
  ],
  resources: [
    { label: 'Name', w: 150, get: (r) => t(r.name) },
    { label: 'Role', w: 100, get: (r) => t(r.role) },
    { label: 'Type', w: 90, get: (r) => t(r.type) },
    { label: 'Phone', w: 110, get: (r) => t(r.phone) },
    { label: 'Email', w: 190, get: (r) => t(r.email) },
    { label: 'Contract start', w: 100, get: (r) => d10(r.contractStart) },
    { label: 'Status', w: 70, get: (r) => activeText(r) },
  ],
  allocations: [
    { label: 'Beneficiary', w: 190, get: (r, db) => beneficiaryLabel(db, r.beneficiaryId) },
    { label: 'Resource 1', w: 130, get: (r, db) => resourceName(db, r.resource1Id) },
    { label: 'Resource 2', w: 130, get: (r, db) => (r.resource2Id ? resourceName(db, r.resource2Id) : '--') },
    { label: 'From', w: 95, get: (r) => d10(r.fromDate) },
    { label: 'Status', w: 70, get: (r) => activeText(r) },
  ],
  uploads: [
    { label: 'Date', w: 95, get: (r) => d10(r.date) },
    { label: 'File', w: 180, get: (r) => t(r.fileName) },
    { label: 'Beneficiary', w: 190, get: (r, db) => beneficiaryLabel(db, r.beneficiaryId) },
    { label: 'Facilitator', w: 130, get: (r, db) => resourceName(db, r.facilitatorId) },
    { label: 'Material', w: 160, get: (r, db) => (r.materialId ? materialLabel(db, r.materialId) : '--') },
  ],
  content: [
    { label: 'Date', w: 95, get: (r) => d10(r.date) },
    { label: 'File / title', w: 180, get: (r) => t(r.fileName || r.title || r.id) },
    { label: 'Type', w: 80, get: (r) => t(r.fileType) },
    { label: 'Activity', w: 130, get: (r) => t(r.activity) },
    { label: 'Material', w: 160, get: (r, db) => (r.materialId ? materialLabel(db, r.materialId) : '--') },
    { label: 'Uploaded by', w: 130, get: (r, db) => resourceName(db, r.uploadedBy) },
  ],
  studentMaster: [
    { label: 'ID', w: 80, get: (r) => t(r.id) },
    { label: 'Name', w: 160, get: (r) => t(r.name) },
    { label: 'Beneficiary', w: 190, get: (r, db) => beneficiaryLabel(db, r.beneficiaryId) },
    { label: 'Parent', w: 130, get: (r) => t(r.parentName) },
    { label: 'Contact', w: 110, get: (r) => t(r.parentContact) },
    { label: 'Joined', w: 95, get: (r) => d10(r.joinedDate) },
  ],
  materialMaster: [
    { label: 'ID', w: 80, get: (r) => t(r.id) },
    { label: 'Category', w: 130, get: (r) => t(r.category) },
    { label: 'Name', w: 180, get: (r) => t(r.name) },
    { label: 'Type', w: 100, get: (r) => t(r.type) },
    { label: 'Activities', w: 200, get: (r) => ((r.activities || []).length ? r.activities.join(', ') : '--') },
  ],
  bookMaster: [
    { label: 'ID', w: 80, get: (r) => t(r.id) },
    { label: 'Title', w: 210, get: (r) => t(r.title) },
    { label: 'Language', w: 90, get: (r) => t(r.language) },
    { label: 'Classification', w: 130, get: (r) => t(r.classification) },
    { label: 'Author', w: 140, get: (r) => t(r.author) },
  ],
  auditCategories: [
    { label: 'No.', w: 60, get: (r) => t(r.id) },
    { label: 'Description', w: 330, get: (r) => t(r.description) },
    { label: 'Status', w: 70, get: (r) => activeText(r) },
  ],
  attendance: [
    { label: 'Date', w: 95, get: (r) => d10(r.date) },
    { label: 'Beneficiary', w: 190, get: (r, db) => beneficiaryLabel(db, r.beneficiaryId) },
    { label: 'Facilitator', w: 130, get: (r, db) => resourceName(db, r.facilitatorId) },
    { label: 'In', w: 60, get: (r) => t(r.timeIn) },
    { label: 'Out', w: 60, get: (r) => t(r.timeOut) },
    { label: 'Override reason', w: 170, get: (r) => t(r.overrideReason) },
  ],
  stockUpdate: [
    { label: 'Beneficiary', w: 190, get: (r, db) => beneficiaryLabel(db, r.beneficiaryId) },
    { label: 'Material', w: 190, get: (r, db) => materialLabel(db, r.materialId) },
    { label: 'Qty', w: 50, get: (r) => t(r.qty) },
    { label: 'Status', w: 90, get: (r) => t(r.status) },
    { label: 'Updated', w: 95, get: (r) => d10(r.lastUpdatedAt) },
    { label: 'By', w: 120, get: (r, db) => resourceName(db, r.lastUpdatedBy) },
  ],
  bookUpdate: [
    { label: 'Beneficiary', w: 190, get: (r, db) => beneficiaryLabel(db, r.beneficiaryId) },
    { label: 'Book', w: 190, get: (r, db) => bookLabel(db, r.bookId) },
    { label: 'Qty', w: 50, get: (r) => t(r.qty) },
    { label: 'Status', w: 90, get: (r) => t(r.status) },
    { label: 'Updated', w: 95, get: (r) => d10(r.lastUpdatedAt) },
    { label: 'By', w: 120, get: (r, db) => resourceName(db, r.lastUpdatedBy) },
  ],
  dsr: [
    { label: 'Date', w: 95, get: (r) => d10(r.dsrDate) },
    { label: 'Facilitator', w: 130, get: (r, db) => resourceName(db, r.resourceId) },
    { label: 'Beneficiary', w: 190, get: (r, db) => beneficiaryLabel(db, r.beneficiaryId) },
    { label: 'Status', w: 90, get: (r) => t(r.status) },
    { label: 'Overall', w: 70, get: (r) => t(r.overallRag) },
    { label: 'Lines', w: 55, get: (r, db) => String(dsrLines(db, r.id).length) },
  ],
  audits: [
    { label: 'Date', w: 95, get: (r) => d10(r.auditDate) },
    { label: 'Beneficiary', w: 190, get: (r, db) => beneficiaryLabel(db, r.beneficiaryId) },
    { label: 'Visit', w: 50, get: (r) => t(r.visitNumber) },
    { label: 'Facilitator', w: 130, get: (r, db) => resourceName(db, r.facilitator1Id) },
    { label: 'Auditor', w: 130, get: (r, db) => (r.auditorId ? resourceName(db, r.auditorId) : '--') },
    { label: 'Status', w: 90, get: (r) => t(r.status) },
    { label: 'Lines', w: 55, get: (r, db) => String(auditLines(db, r.id).length) },
  ],
  dsrOverrides: [
    { label: 'DSR date', w: 95, get: (r) => d10(r.dsrDate) },
    { label: 'Facilitator', w: 130, get: (r, db) => resourceName(db, r.resourceId) },
    { label: 'Beneficiary', w: 190, get: (r, db) => beneficiaryLabel(db, r.beneficiaryId) },
    { label: 'Reason', w: 190, get: (r) => t(r.reason) },
    { label: 'Status', w: 70, get: (r) => activeText(r) },
    { label: 'Granted by', w: 120, get: (r, db) => (r.grantedBy ? resourceName(db, r.grantedBy) : '--') },
  ],
  leaveRequests: [
    { label: 'Facilitator', w: 130, get: (r, db) => resourceName(db, r.resourceId) },
    { label: 'Type', w: 80, get: (r) => t(r.requestType) },
    {
      label: 'When',
      w: 210,
      get: (r) =>
        r.requestType === 'Leave'
          ? `${d10(r.leaveFrom)} to ${d10(r.leaveTo)}`
          : `${d10(r.permissionDate)} ${r.permissionFrom || ''}-${r.permissionTo || ''}`,
    },
    { label: 'Status', w: 90, get: (r) => t(r.status) },
    { label: 'Reason', w: 200, get: (r) => t(r.reason) },
  ],
};

const CHECK_W = 40; // width of the tick-box column

// Tabs that can be narrowed to one beneficiary, and how to read the
// beneficiary off a row. Tabs not listed here have no beneficiary, so they
// don't show the Beneficiary filter.
const BENEFICIARY_OF = {
  beneficiaries: (r) => r.id,
  attendance: (r) => r.beneficiaryId,
  uploads: (r) => r.beneficiaryId,
  allocations: (r) => r.beneficiaryId,
  studentMaster: (r) => r.beneficiaryId,
  stockUpdate: (r) => r.beneficiaryId,
  bookUpdate: (r) => r.beneficiaryId,
  dsr: (r) => r.beneficiaryId,
  audits: (r) => r.beneficiaryId,
  dsrOverrides: (r) => r.beneficiaryId,
};

export default function SearchScreen() {
  const { db, deleteRecord, refresh } = useData();
  const { currentUser } = useAuth();
  const [activeKey, setActiveKey] = useState(GROUPS[0].tables[0]);
  // The table last used in each group, so switching Masters <-> Transactions
  // comes back to where you were.
  const [lastTable, setLastTable] = useState(() => Object.fromEntries(GROUPS.map((g) => [g.key, g.tables[0]])));
  const [linesOpen, setLinesOpen] = useState({});
  const [query, setQuery] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [selectedIds, setSelectedIds] = useState(() => new Set());
  const [benFilter, setBenFilter] = useState(''); // beneficiary id, '' = all (kept when you switch tabs)
  const [detailItem, setDetailItem] = useState(null); // the row whose full record is open in the pop-up
  const [busy, setBusy] = useState(false);

  const config = TABLE_CONFIGS.find((c) => c.key === activeKey);

  // Delete rules: a Programme Admin can delete only rows they have ticked, and only
  // on tabs whose records they may delete (not Resources, Geo, Beneficiaries,
  // Allocations, Attendance, DSR or Audits). Everyone else keeps Delete selected / Delete shown.
  const programmeAdmin = isProgrammeAdmin(currentUser?.role);
  const canDeleteHere = canDeleteFrom(currentUser?.role, config.dbKey);
  const showDelete = canDeleteHere && (!programmeAdmin || selectedIds.size > 0);
  const group = GROUPS.find((g) => g.tables.includes(activeKey)) || GROUPS[0];

  function switchGroup(groupKey) {
    const g = GROUPS.find((x) => x.key === groupKey);
    if (g && g.key !== group.key) switchTable(lastTable[g.key] || g.tables[0]);
  }

  function switchTable(key) {
    const g = GROUPS.find((x) => x.tables.includes(key));
    if (g) setLastTable((prev) => ({ ...prev, [g.key]: key }));
    setActiveKey(key);
    setQuery('');
    setFromDate('');
    setToDate('');
    setSelectedIds(new Set());
    setDetailItem(null);
  }

  const allRows = db[config.dbKey] || [];
  const benOf = BENEFICIARY_OF[config.key]; // undefined on tabs with no beneficiary

  const benOptions = useMemo(() => {
    const list = (db.beneficiaries || []).map((b) => ({ value: b.id, label: beneficiaryLabel(db, b.id) }));
    list.sort((a, b) => a.label.trim().toLowerCase().localeCompare(b.label.trim().toLowerCase()));
    return [{ value: '', label: 'All beneficiaries' }, ...list];
  }, [db.beneficiaries]);

  const filtered = useMemo(() => {
    let rows = allRows;
    if ((config.dateField || config.dateOf) && (fromDate || toDate)) {
      rows = rows.filter((r) => {
        const d = String((config.dateOf ? config.dateOf(r) : r[config.dateField]) || '').slice(0, 10); // timestamps -> YYYY-MM-DD
        if (!d) return false;
        if (fromDate && d < fromDate) return false;
        if (toDate && d > toDate) return false;
        return true;
      });
    }
    if (benOf && benFilter) {
      rows = rows.filter((r) => benOf(r) === benFilter);
    }
    const q = query.trim().toLowerCase();
    if (q) {
      rows = rows.filter((r) => config.searchText(r, db).toLowerCase().includes(q));
    }
    if (config.dateField || config.dateOf) {
      const dateOf = (r) => (config.dateOf ? config.dateOf(r) : r[config.dateField]) || '';
      rows = rows.slice().sort((a, b) => String(dateOf(b)).localeCompare(String(dateOf(a))));
    }
    return rows;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allRows, query, fromDate, toDate, config, benFilter]);

  function toggleSelect(id) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }
  function selectAllShown() {
    setSelectedIds(new Set(filtered.map((r) => r.id)));
  }
  function clearSelection() {
    setSelectedIds(new Set());
  }

  // Which other tables point at a row in this table, and the field they
  // use to do it. Checked before any delete, so deleting (say) a
  // Beneficiary that still has Attendance/Schedule/Sessions/Uploads rows
  // is blocked outright rather than silently orphaning those rows (the
  // database itself just sets the link to null on delete, which is not
  // the same as the data staying meaningful).
  const DEPENDENTS = {
    geo: [{ childDbKey: 'beneficiaries', childField: 'geoId', label: 'Beneficiaries' }],
    beneficiaries: [
      { childDbKey: 'attendance', childField: 'beneficiaryId', label: 'Attendance' },
      { childDbKey: 'uploads', childField: 'beneficiaryId', label: 'Uploads' },
      { childDbKey: 'studentMaster', childField: 'beneficiaryId', label: 'Students' },
      { childDbKey: 'allocations', childField: 'beneficiaryId', label: 'Allocations' },
      { childDbKey: 'stockUpdate', childField: 'beneficiaryId', label: 'Stock' },
      { childDbKey: 'bookUpdate', childField: 'beneficiaryId', label: 'Book stock' },
      { childDbKey: 'dsr', childField: 'beneficiaryId', label: 'DSR' },
      { childDbKey: 'audits', childField: 'beneficiaryId', label: 'Audits' },
    ],
    resources: [
      { childDbKey: 'attendance', childField: 'facilitatorId', label: 'Attendance' },
      { childDbKey: 'uploads', childField: 'facilitatorId', label: 'Uploads' },
      { childDbKey: 'content', childField: 'uploadedBy', label: 'Content (uploaded by)' },
      { childDbKey: 'allocations', childField: 'resource1Id', label: 'Allocations (resource 1)' },
      { childDbKey: 'allocations', childField: 'resource2Id', label: 'Allocations (resource 2)' },
      { childDbKey: 'dsr', childField: 'resourceId', label: 'DSR' },
      { childDbKey: 'audits', childField: 'facilitator1Id', label: 'Audits' },
      { childDbKey: 'audits', childField: 'facilitator2Id', label: 'Audits (as facilitator 2)' },
    ],
    materialMaster: [
      { childDbKey: 'stockUpdate', childField: 'materialId', label: 'Stock' },
      { childDbKey: 'dsrDetail', childField: 'materialId', label: 'DSR lines' },
      { childDbKey: 'content', childField: 'materialId', label: 'Content' },
      { childDbKey: 'uploads', childField: 'materialId', label: 'Uploads' },
    ],
    bookMaster: [{ childDbKey: 'bookUpdate', childField: 'bookId', label: 'Book stock' }],
    auditCategories: [{ childDbKey: 'auditDetail', childField: 'categoryNo', label: 'Audit lines' }],
    // Deleting a DSR / audit also removes its lines (the database cascades),
    // and deleting a student just drops them from DSR lines, so none of
    // those block a delete.
  };

  // Splits a candidate id list into those safe to delete and those with at
  // least one dependent elsewhere, plus a per-child-table count across all
  // blocked ids combined (so the warning says e.g. "34 Attendance, 20
  // Sessions" rather than a confusing per-row breakdown).
  function splitByDependents(ids) {
    const rules = DEPENDENTS[config.dbKey];
    if (!rules || rules.length === 0) return { deletable: ids, blocked: [], blockedCounts: [] };

    const idSet = new Set(ids);
    const blocked = new Set();
    const counts = [];
    for (const rule of rules) {
      const childRows = db[rule.childDbKey] || [];
      const matching = childRows.filter((r) => idSet.has(r[rule.childField]));
      matching.forEach((r) => blocked.add(r[rule.childField]));
      if (matching.length > 0) counts.push({ label: rule.label, count: matching.length });
    }
    return {
      deletable: ids.filter((id) => !blocked.has(id)),
      blocked: ids.filter((id) => blocked.has(id)),
      blockedCounts: counts,
    };
  }

  async function doDelete(ids) {
    setBusy(true);
    const failed = [];
    const CHUNK = 8;
    for (let i = 0; i < ids.length; i += CHUNK) {
      const batch = ids.slice(i, i + CHUNK);
      await Promise.all(
        batch.map((id) =>
          deleteRecord(config.dbKey, id).catch(() => {
            failed.push(id);
          })
        )
      );
    }
    setBusy(false);
    setSelectedIds(new Set());
    refresh().catch(() => {}); // cascaded rows (e.g. a DSR's lines) vanish on the server too
    if (failed.length > 0) {
      Alert.alert('Some records could not be deleted', `${ids.length - failed.length} of ${ids.length} deleted. ${failed.length} failed -- they may be referenced elsewhere.`);
    } else {
      Alert.alert('Deleted', `${ids.length} record(s) removed from ${config.label}.`);
    }
  }

  function handleDeletePress() {
    // A Programme Admin never gets "Delete all shown": only rows they have ticked
    // (and the backend refuses deletes on tables a Programme Admin can't delete from).
    if (programmeAdmin && (selectedIds.size === 0 || !canDeleteHere)) return;
    // With nothing ticked, "all" means every row currently showing (after the
    // search / beneficiary / date filters), not the whole table.
    const candidateIds = selectedIds.size > 0 ? [...selectedIds] : filtered.map((r) => r.id);
    if (candidateIds.length === 0) return Alert.alert('Nothing to delete', `No records are showing in ${config.label}.`);

    const { deletable, blocked, blockedCounts } = splitByDependents(candidateIds);
    const usingSelection = selectedIds.size > 0;

    if (blocked.length > 0) {
      const breakdown = blockedCounts.map((c) => `${c.count} ${c.label}`).join(', ');
      const header = usingSelection
        ? `${blocked.length} of your ${candidateIds.length} selected record(s)`
        : `${blocked.length} of the ${candidateIds.length} record(s) showing in ${config.label}`;
      const message =
        `${header} can't be deleted -- they still have linked records: ${breakdown}. ` +
        `Delete those linked records first (from their own tab here in Search), then come back and delete ${usingSelection ? 'these' : 'the rest'}.` +
        (deletable.length > 0 ? `\n\nThe other ${deletable.length} have no linked records and can be deleted now.` : '');

      const buttons = [{ text: 'Cancel', style: 'cancel' }];
      if (deletable.length > 0) {
        buttons.push({
          text: `Delete the ${deletable.length} that are clear`,
          style: 'destructive',
          onPress: () => doDelete(deletable),
        });
      }
      Alert.alert('Some records have linked data', message, buttons);
      return;
    }

    // Nothing blocked -- same confirmation as before.
    if (usingSelection) {
      Alert.alert(
        'Delete selected records',
        `Delete ${deletable.length} selected record(s) from ${config.label}? This cannot be undone.`,
        [
          { text: 'Cancel', style: 'cancel' },
          { text: `Delete ${deletable.length}`, style: 'destructive', onPress: () => doDelete(deletable) },
        ]
      );
    } else {
      Alert.alert(
        'Delete all shown records',
        `No records are ticked, so this deletes all ${deletable.length} record(s) currently showing in ${config.label} (with your search / filters applied). This cannot be undone.`,
        [
          { text: 'Cancel', style: 'cancel' },
          { text: `Delete ${deletable.length}`, style: 'destructive', onPress: () => doDelete(deletable) },
        ]
      );
    }
  }

  async function handleExportPress() {
    // Ticked rows if any; otherwise every row currently showing. When nothing is
    // filtered out, that is the whole table, so no id list is needed.
    const filteredOut = filtered.length !== allRows.length;
    const ids = selectedIds.size > 0 ? [...selectedIds] : filteredOut ? filtered.map((r) => r.id) : null;
    if (ids && ids.length === 0) return Alert.alert('Nothing to export', `No records are showing in ${config.label}.`);
    setBusy(true);
    try {
      const path = ids
        ? `/api/export/table/${config.dbKey}?ids=${encodeURIComponent(ids.join(','))}`
        : `/api/export/table/${config.dbKey}`;
      const { filename, base64 } = await apiGet(path);
      const fileUri = FileSystem.documentDirectory + filename;
      await FileSystem.writeAsStringAsync(fileUri, base64, { encoding: FileSystem.EncodingType.Base64 });
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(fileUri, {
          mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          dialogTitle: filename,
        });
      } else {
        Alert.alert('Export ready', `Saved to ${fileUri}`);
      }
    } catch (e) {
      Alert.alert('Export failed', e.message || 'Please try again.');
    } finally {
      setBusy(false);
    }
  }

  const cols = COLUMNS[config.key] || [];
  const tableWidth = CHECK_W + cols.reduce((n, c) => n + c.w, 0);

  // Every field of one record, plus (for a DSR / audit) its lines.
  function renderDetails(item) {
    return (
      <View>
        {Object.entries(item)
          .filter(([k]) => !HIDDEN_DETAIL_FIELDS.has(k))
          .map(([k, v]) => (
            <Text key={k} style={{ color: colors.text, fontSize: 12, marginBottom: 3 }}>
              <Text style={{ color: colors.textMuted }}>{friendlyKey(k)}: </Text>
              {renderDetailValue(k, v, db)}
            </Text>
          ))}

        {config.lines && (() => {
          const rows = config.lines.rows(item, db);
          const open = linesOpen[item.id] ?? config.lines.defaultOpen;
          return (
            <View style={{ marginTop: spacing.sm }}>
              <TouchableOpacity
                onPress={() => setLinesOpen((prev) => ({ ...prev, [item.id]: !open }))}
                style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 6 }}
              >
                <Ionicons name={open ? 'chevron-down' : 'chevron-forward'} size={16} color={colors.primary} />
                <Text style={{ color: colors.primary, fontWeight: '700', fontSize: 12, marginLeft: 4 }}>
                  {config.lines.label} ({rows.length})
                </Text>
              </TouchableOpacity>
              {open &&
                (rows.length === 0 ? (
                  <Text style={{ color: colors.textMuted, fontSize: 12 }}>None recorded.</Text>
                ) : (
                  rows.map((l) => config.lines.render(l, db))
                ))}
            </View>
          );
        })()}
      </View>
    );
  }

  return (
    <Screen>
      <Text style={{ fontSize: 20, fontWeight: '800', color: colors.text, marginBottom: spacing.sm }}>Search</Text>

      <View style={{ flexDirection: 'row', marginBottom: spacing.sm }}>
        {GROUPS.map((g, idx) => {
          const on = g.key === group.key;
          return (
            <TouchableOpacity
              key={g.key}
              onPress={() => switchGroup(g.key)}
              style={{
                flex: 1,
                minHeight: 60,
                marginRight: idx === 0 ? spacing.sm : 0,
                paddingVertical: spacing.sm,
                paddingHorizontal: spacing.sm,
                borderRadius: 12,
                borderWidth: 1,
                borderColor: on ? colors.primary : colors.border,
                backgroundColor: on ? colors.primary : colors.chipBg,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Ionicons name={g.icon} size={22} color={on ? '#fff' : colors.primary} />
              <Text style={{ fontSize: 12, fontWeight: '700', textAlign: 'center', marginTop: 2, color: on ? '#fff' : colors.text }}>{g.label}</Text>
            </TouchableOpacity>
          );
        })}
      </View>

      {/* The tables in this group. They wrap onto as many lines as needed, so every one is visible (no sideways scrolling). */}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginBottom: spacing.sm }}>
        {group.tables.map((key) => {
          const c = TABLE_CONFIGS.find((t) => t.key === key);
          const active = c.key === activeKey;
          return (
            <TouchableOpacity
              key={c.key}
              onPress={() => switchTable(c.key)}
              style={{
                minHeight: 32,
                justifyContent: 'center',
                paddingHorizontal: 12,
                marginRight: spacing.xs,
                marginBottom: spacing.xs,
                borderRadius: 16,
                borderWidth: 1,
                borderColor: active ? colors.primary : colors.border,
                backgroundColor: active ? colors.primary : colors.chipBg,
              }}
            >
              <Text numberOfLines={1} style={{ fontSize: 13, fontWeight: '600', color: active ? '#fff' : colors.text }}>
                {c.label} {(db[c.dbKey] || []).length}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>

      {benOf ? (
        <View style={{ flexDirection: 'row', gap: spacing.md }}>
          <View style={{ flex: 1.1 }}>
            <Field label="Search" value={query} onChangeText={setQuery} placeholder={`Search ${config.label}...`} />
          </View>
          <View style={{ flex: 1 }}>
            <Select label="Beneficiary" value={benFilter} onSelect={setBenFilter} options={benOptions} />
          </View>
        </View>
      ) : (
        <Field label="Search" value={query} onChangeText={setQuery} placeholder={`Search ${config.label}...`} />
      )}

      {(config.dateField || config.dateOf) && (
        <View style={{ flexDirection: 'row', gap: spacing.md }}>
          <View style={{ flex: 1 }}>
            <DateField label="From" value={fromDate} onChange={setFromDate} />
          </View>
          <View style={{ flex: 1 }}>
            <DateField label="To" value={toDate} onChange={setToDate} />
          </View>
        </View>
      )}

      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: spacing.sm }}>
        <Text style={{ color: colors.textMuted, fontSize: 12, flex: 1 }}>
          Showing {filtered.length} of {allRows.length} total {'\u00b7'} {selectedIds.size} selected
        </Text>
        <TouchableOpacity onPress={selectedIds.size > 0 ? clearSelection : selectAllShown}>
          <Text style={{ color: colors.primary, fontWeight: '700', fontSize: 12 }}>
            {selectedIds.size > 0 ? 'Clear selection' : 'Select all shown'}
          </Text>
        </TouchableOpacity>
      </View>

      {/* The table: a header row plus one row per record. Scrolls sideways when the columns are wider than the screen. */}
      <View style={{ flex: 1 }}>
        <ScrollView horizontal nestedScrollEnabled showsHorizontalScrollIndicator style={{ flex: 1 }}>
          <View style={{ width: tableWidth }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: colors.chipBg, borderTopWidth: 1, borderBottomWidth: 1, borderColor: colors.border }}>
              <View style={{ width: CHECK_W }} />
              {cols.map((c) => (
                <Text key={c.label} numberOfLines={1} style={{ width: c.w, paddingHorizontal: 6, paddingVertical: 8, fontSize: 12, fontWeight: '800', color: colors.text }}>
                  {c.label}
                </Text>
              ))}
            </View>
            <FlatList
              data={filtered}
              keyExtractor={(item) => item.id}
              style={{ flex: 1 }}
              nestedScrollEnabled
              initialNumToRender={20}
              contentContainerStyle={{ paddingBottom: spacing.md }}
              ListEmptyComponent={<Text style={{ color: colors.textMuted, padding: spacing.md, width: 300 }}>No matching records.</Text>}
              renderItem={({ item, index }) => {
                const selected = selectedIds.has(item.id);
                return (
                  <View style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: selected ? '#FBE9DC' : index % 2 ? colors.chipBg + '66' : colors.card, borderBottomWidth: 1, borderBottomColor: colors.border }}>
                    <TouchableOpacity onPress={() => toggleSelect(item.id)} style={{ width: CHECK_W, alignItems: 'center', justifyContent: 'center', paddingVertical: 8 }}>
                      <View
                        style={{
                          width: 20,
                          height: 20,
                          borderRadius: 5,
                          borderWidth: 2,
                          borderColor: selected ? colors.primary : colors.border,
                          backgroundColor: selected ? colors.primary : 'transparent',
                          alignItems: 'center',
                          justifyContent: 'center',
                        }}
                      >
                        {selected && <Text style={{ color: '#fff', fontSize: 12, fontWeight: '800' }}>{'\u2713'}</Text>}
                      </View>
                    </TouchableOpacity>
                    <TouchableOpacity activeOpacity={0.6} onPress={() => setDetailItem(item)} style={{ flexDirection: 'row' }}>
                      {cols.map((c) => (
                        <Text key={c.label} numberOfLines={2} style={{ width: c.w, paddingHorizontal: 6, paddingVertical: 8, fontSize: 12, color: colors.text }}>
                          {c.get(item, db)}
                        </Text>
                      ))}
                    </TouchableOpacity>
                  </View>
                );
              }}
            />
          </View>
        </ScrollView>
      </View>

      {/* Tap a row to see every field of the record (and a DSR's / audit's lines). */}
      <Modal visible={!!detailItem} animationType="slide" transparent onRequestClose={() => setDetailItem(null)}>
        <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', justifyContent: 'flex-end' }}>
          <View style={{ maxHeight: '85%', backgroundColor: colors.card, borderTopLeftRadius: 16, borderTopRightRadius: 16, padding: spacing.md }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: spacing.sm }}>
              <Text style={{ flex: 1, color: colors.text, fontWeight: '800', fontSize: 14 }}>{detailItem ? config.summary(detailItem, db) : ''}</Text>
              <TouchableOpacity onPress={() => setDetailItem(null)} style={{ padding: 6 }}>
                <Ionicons name="close" size={22} color={colors.text} />
              </TouchableOpacity>
            </View>
            <ScrollView>{detailItem ? renderDetails(detailItem) : null}</ScrollView>
          </View>
        </View>
      </Modal>

      <View style={{ flexDirection: 'row', gap: spacing.md, paddingTop: spacing.sm }}>
        {/* Export is the main (filled) button; Delete is an outlined red button so it isn't the eye-catching one. */}
        <View style={{ flex: 1 }}>
          <PrimaryButton
            title={busy ? 'Working...' : `Export ${selectedIds.size > 0 ? 'selected' : 'shown'}`}
            onPress={handleExportPress}
            disabled={busy}
          />
        </View>
        {showDelete && (
        <View style={{ flex: 1 }}>
          <TouchableOpacity
            onPress={handleDeletePress}
            disabled={busy}
            style={{ borderWidth: 1, borderColor: colors.red, borderRadius: 8, paddingVertical: 12, alignItems: 'center', opacity: busy ? 0.4 : 1 }}
          >
            <Text style={{ color: colors.red, fontWeight: '700', fontSize: 14 }}>
              {busy ? 'Working...' : `Delete ${selectedIds.size > 0 ? 'selected' : 'shown'}`}
            </Text>
          </TouchableOpacity>
        </View>
        )}
      </View>
      {busy && <ActivityIndicator color={colors.primary} style={{ marginTop: spacing.sm }} />}
    </Screen>
  );
}

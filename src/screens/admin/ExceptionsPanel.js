// The Admin dashboard's EXCEPTIONS tab. The numbers come from utils/exceptions.js
// (already narrowed to the dashboard's dates / resource / beneficiary); this file
// lays them out as TABLES, one per kind of exception:
//
//   1. DSR ratings    -- submitted DSRs with a Red or Amber Stock / Book / Overall rating.
//                        The chips at the top filter the table; tap a row to read the DSR.
//   2. Attendance but no DSR
//   3. Arriving late or leaving early (10 minutes' grace)
//   4. Signed in at a beneficiary they aren't assigned to
//   5. Audit rating changes -- one row per beneficiary; tap a row to see both visits and
//      the changed categories grouped by section (green = improved, red = declined).
//
// Every row has a "Done" tick for an exception the admin has dealt with. A ticked
// exception drops out of the counts and the table (turn on "Show done" to see it again,
// with who ticked it and when); un-tick it to bring it back. Ticks are saved on the
// server (table exception_review), so every admin sees the same ones.
//
// Tap a column heading to sort by it (tap again to reverse, a third time to go back to the
// default newest-first order).
import React, { useMemo, useState } from 'react';
import { Alert, Modal, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Card } from '../../components/UI';
import { DsrSummary } from '../facilitator/DsrScreen';
import { useData } from '../../data/store';
import { GRACE_MINUTES, reviewKey } from '../../utils/exceptions';
import { compareText } from '../../utils/sort';
import { colors, spacing } from '../../theme';

const benLabel = (b) => (b ? `${b.school}${b.class ? ' - ' + b.class : ''}${b.section ? ' ' + b.section : ''}` : '--');
const muted = { color: colors.textMuted, fontSize: 12 };
const TICK_W = 56;
const ROW_CAP = 100; // rows shown before "Show all"

// A section header: a title and a count (of what's still open) that opens / closes the section.
function SectionHeader({ title, note, count, open, onPress }) {
  return (
    <TouchableOpacity onPress={onPress} style={{ flexDirection: 'row', alignItems: 'center' }}>
      <Ionicons name={open ? 'chevron-down' : 'chevron-forward'} size={18} color={colors.primary} />
      <View style={{ flex: 1, marginLeft: spacing.sm }}>
        <Text style={{ fontWeight: '800', color: colors.text }}>{title}</Text>
        {note ? <Text style={{ color: colors.textMuted, fontSize: 11 }}>{note}</Text> : null}
      </View>
      <View style={{ minWidth: 34, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 14, alignItems: 'center', backgroundColor: count > 0 ? colors.red : colors.chipBg }}>
        <Text style={{ color: count > 0 ? '#fff' : colors.textMuted, fontWeight: '800' }}>{count}</Text>
      </View>
    </TouchableOpacity>
  );
}

function TickBox({ checked, busy, onPress }) {
  return (
    <TouchableOpacity onPress={onPress} disabled={busy} style={{ width: TICK_W, alignItems: 'center', justifyContent: 'center', paddingVertical: 8, opacity: busy ? 0.4 : 1 }}>
      <View
        style={{
          width: 22,
          height: 22,
          borderRadius: 5,
          borderWidth: 2,
          borderColor: checked ? colors.green : colors.border,
          backgroundColor: checked ? colors.green : 'transparent',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        {checked ? <Text style={{ color: '#fff', fontSize: 13, fontWeight: '800' }}>{'\u2713'}</Text> : null}
      </View>
    </TouchableOpacity>
  );
}

// The table. columns: [{ label, w, text(row), color?(row), sort?(row) }]. The first column is the
// "Done" tick. `reviewOf(row)` returns the saved tick (or undefined), `byText(row)` says who ticked it.
function ExceptionTable({ columns, rows, keyOf, reviewOf, busyKeys, onTick, onOpenRow, doneText }) {
  const [sort, setSort] = useState(null); // { i, dir }
  const [all, setAll] = useState(false);

  const sorted = useMemo(() => {
    if (!sort) return rows;
    const col = columns[sort.i];
    const val = (r) => (col.sort ? col.sort(r) : col.text(r));
    return [...rows].sort((a, b) => {
      const x = val(a);
      const y = val(b);
      const c = typeof x === 'number' && typeof y === 'number' ? x - y : compareText(x, y);
      return sort.dir * (c < 0 ? -1 : c > 0 ? 1 : 0);
    });
  }, [rows, sort, columns]);

  const shown = all ? sorted : sorted.slice(0, ROW_CAP);
  const tableWidth = TICK_W + columns.reduce((n, c) => n + c.w, 0) + (doneText ? 170 : 0);

  function clickHeading(i) {
    setSort((cur) => (!cur || cur.i !== i ? { i, dir: 1 } : cur.dir === 1 ? { i, dir: -1 } : null));
  }

  return (
    <View>
      <ScrollView horizontal nestedScrollEnabled showsHorizontalScrollIndicator>
        <View style={{ width: tableWidth }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: colors.chipBg, borderTopWidth: 1, borderBottomWidth: 1, borderColor: colors.border }}>
            <Text style={{ width: TICK_W, textAlign: 'center', paddingVertical: 8, fontSize: 12, fontWeight: '800', color: colors.text }}>Done</Text>
            {columns.map((c, i) => (
              <TouchableOpacity key={c.label} onPress={() => clickHeading(i)} style={{ width: c.w, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 6, paddingVertical: 8 }}>
                <Text numberOfLines={1} style={{ fontSize: 12, fontWeight: '800', color: colors.text }}>{c.label}</Text>
                {sort && sort.i === i ? <Text style={{ fontSize: 11, color: colors.primary, marginLeft: 3 }}>{sort.dir === 1 ? '\u25B2' : '\u25BC'}</Text> : null}
              </TouchableOpacity>
            ))}
            {doneText ? <Text style={{ width: 170, paddingHorizontal: 6, fontSize: 12, fontWeight: '800', color: colors.text }}>Done by</Text> : null}
          </View>

          {shown.map((r, index) => {
            const key = keyOf(r);
            const review = reviewOf(r);
            return (
              <View key={key} style={{ flexDirection: 'row', alignItems: 'center', borderBottomWidth: 1, borderBottomColor: colors.border, opacity: review ? 0.6 : 1, backgroundColor: index % 2 ? colors.chipBg + '66' : 'transparent' }}>
                <TickBox checked={!!review} busy={busyKeys.has(key)} onPress={() => onTick(r)} />
                <TouchableOpacity activeOpacity={onOpenRow ? 0.6 : 1} onPress={onOpenRow ? () => onOpenRow(r) : undefined} style={{ flexDirection: 'row', alignItems: 'center' }}>
                  {columns.map((c) => (
                    <Text key={c.label} numberOfLines={2} style={{ width: c.w, paddingHorizontal: 6, paddingVertical: 8, fontSize: 12, color: (c.color && c.color(r)) || colors.text, fontWeight: c.color && c.color(r) ? '700' : '400' }}>
                      {c.text(r)}
                    </Text>
                  ))}
                  {doneText ? <Text numberOfLines={2} style={{ width: 170, paddingHorizontal: 6, fontSize: 11, color: colors.textMuted }}>{review ? doneText(review) : ''}</Text> : null}
                </TouchableOpacity>
              </View>
            );
          })}
        </View>
      </ScrollView>
      {sorted.length > ROW_CAP && !all ? (
        <TouchableOpacity onPress={() => setAll(true)} style={{ paddingVertical: spacing.sm }}>
          <Text style={{ color: colors.primary, fontWeight: '700', fontSize: 12 }}>Showing {ROW_CAP} of {sorted.length} - show all</Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

export default function ExceptionsPanel({ db, result }) {
  const { addRecord, deleteRecord, nextId } = useData();
  const [open, setOpen] = useState({}); // section key -> expanded
  const [showDone, setShowDone] = useState({}); // section key -> include ticked rows
  const [ragPick, setRagPick] = useState(null); // { kind, rag }
  const [busyKeys, setBusyKeys] = useState(() => new Set());
  const [detail, setDetail] = useState(null); // { type: 'dsr', dsr } | { type: 'audit', c }
  const [catOpen, setCatOpen] = useState({}); // `${beneficiaryId}|${section}` -> expanded

  const resName = (id) => db.resources.find((r) => r.id === id)?.name || '--';
  const benName = (id) => benLabel(db.beneficiaries.find((b) => b.id === id));
  const toggle = (key) => setOpen((cur) => ({ ...cur, [key]: !cur[key] }));

  // ---- saved ticks ---------------------------------------------------------------------
  const reviewByKey = useMemo(() => {
    const map = {};
    (db.exceptionReviews || []).forEach((r) => (map[r.exceptionKey] = r));
    return map;
  }, [db.exceptionReviews]);
  const doneText = (review) => `${resName(review.reviewedBy)}, ${String(review.reviewedAt || '').slice(0, 10)}`;

  async function tick(type, key) {
    const existing = reviewByKey[key];
    setBusyKeys((cur) => new Set(cur).add(key));
    try {
      if (existing) await deleteRecord('exceptionReviews', existing.id);
      else await addRecord('exceptionReviews', { id: nextId('XR', 'exceptionReviews'), exceptionKey: key, exceptionType: type });
    } catch (e) {
      Alert.alert('Could not save the tick', e?.message || String(e));
    } finally {
      setBusyKeys((cur) => {
        const next = new Set(cur);
        next.delete(key);
        return next;
      });
    }
  }

  // Rows to show in a section: the open ones, or all of them with "Show done" on.
  const visible = (sectionKey, list, keyOf) => (showDone[sectionKey] ? list : list.filter((x) => !reviewByKey[keyOf(x)]));
  const openCount = (list, keyOf) => list.filter((x) => !reviewByKey[keyOf(x)]).length;
  const doneToggle = (sectionKey, list, keyOf) => {
    const done = list.length - openCount(list, keyOf);
    if (done === 0) return null;
    return (
      <TouchableOpacity onPress={() => setShowDone((cur) => ({ ...cur, [sectionKey]: !cur[sectionKey] }))} style={{ paddingVertical: spacing.sm }}>
        <Text style={{ color: colors.primary, fontWeight: '700', fontSize: 12 }}>{showDone[sectionKey] ? `Hide done (${done})` : `Show done (${done})`}</Text>
      </TouchableOpacity>
    );
  };
  const none = <Text style={[muted, { marginTop: spacing.sm }]}>None.</Text>;
  const ragColor = (v) => (v === 'Red' ? colors.red : v === 'Amber' ? colors.amber : undefined);

  // ---- 1. DSR ratings -------------------------------------------------------------------
  const ragAll = useMemo(() => {
    const map = new Map();
    ['stock', 'book', 'overall'].forEach((kind) => ['Red', 'Amber'].forEach((rag) => result.rag[kind][rag].forEach((d) => map.set(d.id, d))));
    return [...map.values()].sort((a, b) => String(b.dsrDate).localeCompare(String(a.dsrDate)));
  }, [result]);
  const ragList = ragPick ? ragAll.filter((d) => d[`${ragPick.kind}Rag`] === ragPick.rag) : ragAll;
  const ragOpen = openCount(ragAll, reviewKey.rag);
  const ragColumns = [
    { label: 'Date', w: 95, text: (d) => d.dsrDate || '--' },
    { label: 'Resource', w: 140, text: (d) => resName(d.resourceId) },
    { label: 'Beneficiary', w: 190, text: (d) => benName(d.beneficiaryId) },
    { label: 'Stock', w: 70, text: (d) => d.stockRag || '--', color: (d) => ragColor(d.stockRag) },
    { label: 'Book', w: 70, text: (d) => d.bookRag || '--', color: (d) => ragColor(d.bookRag) },
    { label: 'Overall', w: 75, text: (d) => d.overallRag || '--', color: (d) => ragColor(d.overallRag) },
  ];
  const RAG_ROWS = [
    { kind: 'stock', label: 'Stock' },
    { kind: 'book', label: 'Book' },
    { kind: 'overall', label: 'Overall' },
  ];
  const ragColors = { Red: colors.red, Amber: colors.amber };

  // ---- 5. audit changes -----------------------------------------------------------------
  const auditColumns = [
    { label: 'Beneficiary', w: 200, text: (c) => benName(c.beneficiaryId) },
    { label: 'Latest visit', w: 100, text: (c) => c.latest.auditDate || '--' },
    { label: 'Previous visit', w: 105, text: (c) => c.previous.auditDate || '--' },
    { label: 'Changed', w: 80, text: (c) => String(c.changes.length), sort: (c) => c.changes.length },
    { label: 'Improved', w: 80, text: (c) => String(c.changes.filter((x) => x.delta > 0).length), color: (c) => (c.changes.some((x) => x.delta > 0) ? colors.green : undefined), sort: (c) => c.changes.filter((x) => x.delta > 0).length },
    { label: 'Declined', w: 80, text: (c) => String(c.changes.filter((x) => x.delta < 0).length), color: (c) => (c.changes.some((x) => x.delta < 0) ? colors.red : undefined), sort: (c) => c.changes.filter((x) => x.delta < 0).length },
  ];
  const headerLine = (a) =>
    `${a.auditDate}, ${a.timeFrom || '--'} to ${a.timeTo || '--'}, ${[a.facilitator1Id, a.facilitator2Id].filter(Boolean).map(resName).join(' & ') || '--'}`;

  function renderAuditDetail(c) {
    const sections = {};
    c.changes.forEach((ch) => {
      const major = String(ch.categoryNo).split('.')[0];
      (sections[major] = sections[major] || []).push(ch);
    });
    return (
      <View>
        <Text style={{ color: colors.text, fontSize: 12 }}>
          <Text style={{ fontWeight: '700' }}>Latest visit: </Text>
          {headerLine(c.latest)}
        </Text>
        <Text style={{ color: colors.text, fontSize: 12, marginBottom: spacing.sm }}>
          <Text style={{ fontWeight: '700' }}>Previous visit: </Text>
          {headerLine(c.previous)}
        </Text>
        {Object.keys(sections)
          .sort((a, b) => Number(a) - Number(b))
          .map((major) => {
            const key = `${c.beneficiaryId}|${major}`;
            const catIsOpen = !!catOpen[key];
            const heading = db.auditCategories.find((x) => x.id === major);
            return (
              <View key={major} style={{ borderWidth: 1, borderColor: colors.border, borderRadius: 8, marginBottom: spacing.xs, overflow: 'hidden' }}>
                <TouchableOpacity onPress={() => setCatOpen((cur) => ({ ...cur, [key]: !catIsOpen }))} style={{ flexDirection: 'row', alignItems: 'center', padding: spacing.sm, backgroundColor: colors.chipBg }}>
                  <Ionicons name={catIsOpen ? 'chevron-down' : 'chevron-forward'} size={14} color={colors.primary} />
                  <Text style={{ flex: 1, marginLeft: spacing.xs, color: colors.text, fontWeight: '700', fontSize: 12 }}>
                    {major}.0  {heading?.description || ''}
                  </Text>
                  <Text style={{ color: colors.textMuted, fontSize: 11 }}>{sections[major].length}</Text>
                </TouchableOpacity>
                {catIsOpen
                  ? sections[major].map((ch) => {
                      const better = ch.delta > 0;
                      const tone = better ? colors.green : colors.red;
                      return (
                        <View key={ch.categoryNo} style={{ flexDirection: 'row', alignItems: 'center', padding: spacing.sm, borderTopWidth: 1, borderTopColor: colors.border }}>
                          <View style={{ flex: 1, paddingRight: spacing.sm }}>
                            <Text style={{ color: colors.text, fontSize: 12 }}>{ch.categoryNo}  {ch.description}</Text>
                          </View>
                          <Text style={{ color: colors.textMuted, fontSize: 12 }}>Prev {ch.previousRating}</Text>
                          <Ionicons name={better ? 'arrow-up' : 'arrow-down'} size={14} color={tone} style={{ marginHorizontal: 4 }} />
                          <Text style={{ color: tone, fontWeight: '800', fontSize: 13 }}>Now {ch.latestRating}</Text>
                        </View>
                      );
                    })
                  : null}
              </View>
            );
          })}
      </View>
    );
  }

  // A plain table section for the three attendance-style exceptions.
  function simpleSection({ id, title, note, list, keyOf, type, columns, rowKey }) {
    const rows = visible(id, list, keyOf);
    return (
      <Card>
        <SectionHeader title={title} note={note} count={openCount(list, keyOf)} open={!!open[id]} onPress={() => toggle(id)} />
        {open[id] ? (
          <View style={{ marginTop: spacing.sm }}>
            {rows.length === 0 ? (
              none
            ) : (
              <ExceptionTable
                columns={columns}
                rows={rows}
                keyOf={rowKey || keyOf}
                reviewOf={(r) => reviewByKey[keyOf(r)]}
                busyKeys={busyKeys}
                onTick={(r) => tick(type, keyOf(r))}
                doneText={showDone[id] ? doneText : null}
              />
            )}
            {doneToggle(id, list, keyOf)}
          </View>
        ) : null}
      </Card>
    );
  }

  return (
    <View>
      {/* ------------------------------------------------ 1. DSR ratings */}
      <Card>
        <SectionHeader title="DSR ratings (submitted DSRs)" note="Red or Amber Stock, Book or Overall. Tap a chip to filter, a row to read the DSR." count={ragOpen} open={!!open.rag} onPress={() => toggle('rag')} />
        {open.rag ? (
          <View style={{ marginTop: spacing.sm }}>
            {RAG_ROWS.map(({ kind, label }) => (
              <View key={kind} style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 3 }}>
                <Text style={{ width: 70, color: colors.text, fontWeight: '700' }}>{label}</Text>
                {['Red', 'Amber'].map((rag) => {
                  const n = openCount(result.rag[kind][rag], reviewKey.rag);
                  const on = ragPick && ragPick.kind === kind && ragPick.rag === rag;
                  return (
                    <TouchableOpacity
                      key={rag}
                      onPress={() => setRagPick(on ? null : { kind, rag })}
                      style={{ marginRight: spacing.sm, paddingVertical: 5, paddingHorizontal: 12, borderRadius: 16, borderWidth: 1, borderColor: ragColors[rag], backgroundColor: on ? ragColors[rag] : 'transparent' }}
                    >
                      <Text style={{ color: on ? '#fff' : ragColors[rag], fontWeight: '800' }}>
                        {rag} {n}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            ))}
            <View style={{ marginTop: spacing.sm }}>
              {visible('rag', ragList, reviewKey.rag).length === 0 ? (
                none
              ) : (
                <ExceptionTable
                  columns={ragColumns}
                  rows={visible('rag', ragList, reviewKey.rag)}
                  keyOf={reviewKey.rag}
                  reviewOf={(d) => reviewByKey[reviewKey.rag(d)]}
                  busyKeys={busyKeys}
                  onTick={(d) => tick('rag', reviewKey.rag(d))}
                  onOpenRow={(d) => setDetail({ type: 'dsr', dsr: d })}
                  doneText={showDone.rag ? doneText : null}
                />
              )}
              {doneToggle('rag', ragList, reviewKey.rag)}
            </View>
          </View>
        ) : null}
      </Card>

      {/* ------------------------------------------------ 2. attendance but no DSR */}
      {simpleSection({
        id: 'noDsr',
        title: 'Attendance but no DSR',
        note: 'Timed in, but no submitted DSR for that day and beneficiary',
        list: result.noDsr,
        keyOf: reviewKey.noDsr,
        type: 'noDsr',
        columns: [
          { label: 'Date', w: 95, text: (x) => x.date || '--' },
          { label: 'Resource', w: 150, text: (x) => resName(x.resourceId) },
          { label: 'Beneficiary', w: 200, text: (x) => benName(x.beneficiaryId) },
        ],
      })}

      {/* ------------------------------------------------ 3. late or early */}
      {simpleSection({
        id: 'lateEarly',
        title: 'Arriving late or leaving early',
        note: `Against the beneficiary's opening and closing times, with ${GRACE_MINUTES} minutes' grace`,
        list: result.lateEarly,
        keyOf: reviewKey.late,
        type: 'late',
        columns: [
          { label: 'Date', w: 95, text: (x) => x.date || '--' },
          { label: 'Resource', w: 140, text: (x) => resName(x.resourceId) },
          { label: 'Beneficiary', w: 190, text: (x) => benName(x.beneficiaryId) },
          { label: 'Issue', w: 100, text: (x) => x.kind },
          { label: 'In (expected)', w: 115, text: (x) => `${x.actualIn || '--'} (${x.expectedIn || '--'})` },
          { label: 'Out (expected)', w: 120, text: (x) => `${x.actualOut || '--'} (${x.expectedOut || '--'})` },
          { label: 'Late (min)', w: 80, text: (x) => (x.lateBy ? String(x.lateBy) : '--'), color: (x) => (x.lateBy ? colors.red : undefined), sort: (x) => x.lateBy },
          { label: 'Early (min)', w: 85, text: (x) => (x.earlyBy ? String(x.earlyBy) : '--'), color: (x) => (x.earlyBy ? colors.red : undefined), sort: (x) => x.earlyBy },
        ],
      })}

      {/* ------------------------------------------------ 4. non-assigned beneficiary */}
      {simpleSection({
        id: 'nonAssigned',
        title: 'Signed in at a non-assigned beneficiary',
        note: 'Compared with their current allocations',
        list: result.nonAssigned,
        keyOf: reviewKey.nonAssigned,
        type: 'nonAssigned',
        columns: [
          { label: 'Date', w: 95, text: (x) => x.date || '--' },
          { label: 'Resource', w: 150, text: (x) => resName(x.resourceId) },
          { label: 'Signed in at', w: 200, text: (x) => benName(x.loggedBeneficiaryId), color: () => colors.red },
          { label: 'Assigned to', w: 230, text: (x) => x.assignedBeneficiaryIds.map(benName).join(', ') || 'none' },
        ],
      })}

      {/* ------------------------------------------------ 5. audit changes */}
      <Card>
        <SectionHeader
          title="Audit rating changes"
          note="Beneficiaries whose latest visit rated a category differently from the visit before. Tap a row for details."
          count={openCount(result.auditChanges, reviewKey.audit)}
          open={!!open.audit}
          onPress={() => toggle('audit')}
        />
        {open.audit ? (
          <View style={{ marginTop: spacing.sm }}>
            {visible('audit', result.auditChanges, reviewKey.audit).length === 0 ? (
              none
            ) : (
              <ExceptionTable
                columns={auditColumns}
                rows={visible('audit', result.auditChanges, reviewKey.audit)}
                keyOf={reviewKey.audit}
                reviewOf={(c) => reviewByKey[reviewKey.audit(c)]}
                busyKeys={busyKeys}
                onTick={(c) => tick('audit', reviewKey.audit(c))}
                onOpenRow={(c) => setDetail({ type: 'audit', c })}
                doneText={showDone.audit ? doneText : null}
              />
            )}
            {doneToggle('audit', result.auditChanges, reviewKey.audit)}
          </View>
        ) : null}
      </Card>

      {/* ------------------------------------------------ details pop-up */}
      <Modal visible={!!detail} animationType="slide" transparent onRequestClose={() => setDetail(null)}>
        <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', justifyContent: 'flex-end' }}>
          <View style={{ maxHeight: '88%', backgroundColor: colors.card, borderTopLeftRadius: 16, borderTopRightRadius: 16, padding: spacing.md }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: spacing.sm }}>
              <Text style={{ flex: 1, color: colors.text, fontWeight: '800', fontSize: 14 }}>
                {detail?.type === 'dsr' ? `DSR - ${detail.dsr.dsrDate}, ${resName(detail.dsr.resourceId)}` : detail?.type === 'audit' ? `Audit - ${benName(detail.c.beneficiaryId)}` : ''}
              </Text>
              <TouchableOpacity onPress={() => setDetail(null)} style={{ padding: 6 }}>
                <Ionicons name="close" size={22} color={colors.text} />
              </TouchableOpacity>
            </View>
            <ScrollView>
              {detail?.type === 'dsr' ? (
                <>
                  <Text style={[muted, { marginBottom: spacing.sm }]}>{benName(detail.dsr.beneficiaryId)}</Text>
                  <DsrSummary dsr={detail.dsr} db={db} />
                </>
              ) : detail?.type === 'audit' ? (
                renderAuditDetail(detail.c)
              ) : null}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </View>
  );
}

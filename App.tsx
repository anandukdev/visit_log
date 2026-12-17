import React, { useEffect, useRef, useState } from 'react';
import {
  AppState,
  BackHandler,
  FlatList,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import NetInfo from '@react-native-community/netinfo';
import { createAsyncStorage } from '@react-native-async-storage/async-storage';
import { createLog, Draft, outcomes, Visit } from './visits';

// Local PUT stub. Replaying the same ID replaces the same receipt.
const receipts = createAsyncStorage('receipts');
const log = createLog(
  createAsyncStorage('visits'),
  async ({ id, shop, time, note, outcome }) => {
    await new Promise<void>(resolve => setTimeout(resolve, 700));
    if (!(await NetInfo.fetch()).isConnected) throw Error('Disconnected');
    await receipts.setItem(id, JSON.stringify({ shop, time, note, outcome }));
  },
);
const green = '#086653';
function Button({
  label,
  action,
  disabled = false,
}: {
  label: string;
  action: () => void;
  disabled?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={action}
      style={({ pressed }) => [s.button, (pressed || disabled) && s.dim]}
    >
      <Text style={s.white}>{label}</Text>
    </Pressable>
  );
}
function Form({
  close,
  added,
}: {
  close: () => void;
  added: (v: Visit) => void;
}) {
  const [shop, setShop] = useState('');
  const [note, setNote] = useState('');
  const [outcome, choose] = useState<Draft['outcome']>();
  const [error, warn] = useState('');
  const [saving, busy] = useState(false);
  const lock = useRef(false);
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!lock.current) close();
      return true;
    });
    return () => sub.remove();
  }, [close]);
  async function save() {
    if (lock.current) return;
    if (!shop.trim() || !outcome)
      return warn('Enter a shop name and choose an outcome.');
    lock.current = true;
    busy(true);
    try {
      added(await log.save({ shop: shop.trim(), note: note.trim(), outcome }));
    } catch {
      warn('Could not save on this phone. Check free space and try again.');
      busy(false);
      lock.current = false;
    }
  }
  return (
    <KeyboardAvoidingView
      style={s.fill}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={s.stack}
      >
        <Pressable disabled={saving} onPress={close}>
          <Text style={s.link}>‹ Cancel</Text>
        </Pressable>
        <Text style={s.title}>Log a visit</Text>
        <Text style={s.bold}>Shop name</Text>
        <TextInput
          accessibilityLabel="Shop name"
          style={s.input}
          value={shop}
          onChangeText={setShop}
          placeholder="Enter shop name"
          maxLength={100}
        />
        <Text style={s.bold}>Outcome</Text>
        <View style={s.options}>
          {outcomes.map(o => (
            <Pressable
              key={o}
              accessibilityRole="radio"
              accessibilityState={{ checked: o === outcome }}
              onPress={() => choose(o)}
              style={[s.choice, o === outcome && s.selected]}
            >
              <Text style={o === outcome ? s.white : s.bold}>{o}</Text>
            </Pressable>
          ))}
        </View>
        <Text style={s.bold}>Note (optional)</Text>
        <TextInput
          accessibilityLabel="Note"
          multiline
          style={[s.input, s.note]}
          value={note}
          onChangeText={setNote}
          maxLength={1000}
          placeholder="What happened?"
        />
        {!!error && (
          <Text accessibilityRole="alert" style={s.warn}>
            {error}
          </Text>
        )}
        <Button
          label={saving ? 'Saving…' : 'Save visit'}
          action={save}
          disabled={saving}
        />
        <Text style={s.muted}>Saved on this phone, even when offline.</Text>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function Home() {
  const [rows, setRows] = useState<Visit[]>([]);
  const [state, setState] = useState('loading');
  const [online, connect] = useState(false);
  const [form, open] = useState(false);
  const [now, tick] = useState(Date.now);
  const [problem, report] = useState(false);
  function load() {
    setState('loading');
    log
      .load()
      .then(data => {
        setRows(data);
        setState('ready');
      })
      .catch(() => setState('failed'));
  }
  useEffect(() => {
    load();
    const stop = NetInfo.addEventListener(n =>
      connect(!!n.isConnected && n.isInternetReachable !== false),
    );
    const refresh = () => tick(Date.now());
    const sub = AppState.addEventListener('change', refresh);
    const timer = setInterval(refresh, 1000);
    return () => {
      stop();
      sub.remove();
      clearInterval(timer);
    };
  }, []);
  async function retry(v: Visit, force = false) {
    try {
      const updated = await log.sync(v, force);
      if (updated) {
        setRows(old => old.map(r => (r.id === v.id ? updated : r)));
        report(false);
      }
    } catch {
      report(true);
    }
  }
  useEffect(() => {
    if (online) {
      const due = rows.find(v => !v.synced && v.retryAt <= now);
      if (due) retry(due);
    }
  }, [now, online, rows]);
  if (form)
    return (
      <Form
        close={() => open(false)}
        added={v => {
          setRows(old => [v, ...old]);
          tick(Date.now());
          open(false);
        }}
      />
    );
  const date = new Date(now);
  const today = rows.filter(
    v => new Date(v.time).toDateString() === date.toDateString(),
  );
  const pending = rows.filter(v => !v.synced);
  return (
    <>
      <View style={s.stack}>
        <View style={s.row}>
          <Text style={s.brand}>VISITLOG</Text>
          <Text style={online ? s.link : s.warn}>
            {online ? '● Online' : '○ Offline'}
          </Text>
        </View>
        <Text style={s.title}>Today’s visits</Text>
        <Text style={s.muted}>
          {date.toLocaleDateString(undefined, {
            weekday: 'long',
            month: 'short',
            day: 'numeric',
          })}{' '}
          · {today.length} {today.length === 1 ? 'visit' : 'visits'}
        </Text>
        {state === 'ready' && (
          <Text style={s.banner}>
            {pending.length
              ? pending.length +
                ' waiting to sync' +
                (online ? '' : ' · Saved on this phone')
              : online
              ? 'All visits synced'
              : 'Offline · You can still log visits'}
          </Text>
        )}
        {problem && (
          <Text style={s.warn}>Could not store sync status. Retrying…</Text>
        )}
      </View>
      <FlatList
        data={today}
        keyExtractor={v => v.id}
        contentContainerStyle={s.list}
        ListEmptyComponent={
          <View style={s.empty}>
            <Text style={s.heading}>
              {state === 'failed'
                ? 'Could not read visits'
                : state === 'loading'
                ? 'Opening visits…'
                : 'No visits yet'}
            </Text>
            {state === 'failed' ? (
              <Button label="Try again" action={load} />
            ) : state === 'ready' ? (
              <Text style={s.muted}>
                Log your first shop visit to get started.
              </Text>
            ) : null}
          </View>
        }
        renderItem={({ item: v }) => (
          <View style={s.card}>
            <View style={s.row}>
              <Text style={[s.heading, s.fill]}>{v.shop}</Text>
              <Text style={s.muted}>
                {new Date(v.time).toLocaleTimeString(undefined, {
                  hour: '2-digit',
                  minute: '2-digit',
                })}
              </Text>
            </View>
            {!!v.note && <Text style={s.muted}>{v.note}</Text>}
            <View style={s.row}>
              <Text style={s.bold}>{v.outcome}</Text>
              {v.synced ? (
                <Text style={s.link}>✓ Synced</Text>
              ) : v.failures && online ? (
                <Pressable hitSlop={10} onPress={() => retry(v, true)}>
                  <Text style={s.warn}>Failed · Retry</Text>
                </Pressable>
              ) : (
                <Text style={s.warn}>Pending</Text>
              )}
            </View>
          </View>
        )}
      />
      <View style={s.footer}>
        <Button
          label="+  Log a visit"
          action={() => open(true)}
          disabled={state !== 'ready'}
        />
      </View>
    </>
  );
}
export default function App() {
  return (
    <SafeAreaProvider>
      <SafeAreaView style={s.page}>
        <StatusBar barStyle="dark-content" />
        <Home />
      </SafeAreaView>
    </SafeAreaProvider>
  );
}
const s = StyleSheet.create({
  page: { flex: 1, backgroundColor: '#F4F6F2' },
  fill: { flex: 1 },
  stack: { padding: 22, gap: 15 },
  list: { paddingHorizontal: 20, paddingBottom: 24, gap: 12, flexGrow: 1 },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
    flexWrap: 'wrap',
  },
  brand: { letterSpacing: 2, fontWeight: '900', color: green },
  title: {
    fontSize: 34,
    fontWeight: '800',
    letterSpacing: -1,
    color: '#142F29',
  },
  heading: { fontSize: 20, fontWeight: '700', color: '#142F29' },
  bold: { fontSize: 16, fontWeight: '600', color: '#223C36' },
  muted: { fontSize: 15, lineHeight: 22, color: '#536761' },
  link: { color: green, fontWeight: '700', paddingVertical: 6 },
  warn: { color: '#974409', fontWeight: '700' },
  banner: {
    padding: 14,
    borderRadius: 12,
    backgroundColor: '#DCEFE6',
    color: '#105445',
    fontWeight: '600',
  },
  card: {
    padding: 18,
    borderRadius: 18,
    backgroundColor: 'white',
    gap: 10,
    borderWidth: 1,
    borderColor: '#DEE6E0',
  },
  empty: { flex: 1, justifyContent: 'center', alignItems: 'center', gap: 10 },
  footer: { padding: 20 },
  button: {
    backgroundColor: green,
    padding: 18,
    borderRadius: 16,
    alignItems: 'center',
  },
  white: { fontSize: 16, color: 'white', fontWeight: '700' },
  dim: { opacity: 0.5 },
  input: {
    borderWidth: 1,
    borderColor: '#CBD7D1',
    borderRadius: 12,
    backgroundColor: 'white',
    padding: 15,
    color: '#142F29',
    fontSize: 17,
  },
  note: { minHeight: 110, textAlignVertical: 'top' },
  options: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  choice: {
    width: '48%',
    paddingVertical: 16,
    alignItems: 'center',
    borderRadius: 12,
    backgroundColor: 'white',
  },
  selected: { backgroundColor: green },
});

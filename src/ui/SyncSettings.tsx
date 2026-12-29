/** Settings and Home: sync with your other devices. Not shown where there is no sync (the web demo, a browser). */
import { useState } from 'react';
import type { Key } from '../i18n';
import { Dialog } from './Dialog';
import { useApp } from './app';
import type { AskProblem, LanSync } from './lanSync';

const PROBLEMS: Record<AskProblem, Key> = {
  address: 'lanProblemAddress',
  unreachable: 'lanProblemUnreachable',
  code: 'lanProblemCode',
  locked: 'lanProblemLocked',
  noPairing: 'lanProblemNoPairing',
  unknown: 'lanProblemUnknown',
  update: 'lanProblemUpdate',
  broken: 'lanProblemBroken',
  interrupted: 'lanProblemInterrupted',
};

/** Progress, then a receipt or what is needed. */
function SyncStatus({ lan }: { lan: LanSync }) {
  const { t, away } = useApp();
  if (lan.busy) {
    if (lan.paused || away) {
      return (
        <p className="sync-status" role="status" data-testid="sync-progress">
          {t('workPaused')}
        </p>
      );
    }
    return (
      <p className="sync-status" role="status" data-testid="sync-progress">
        {t(lan.busy === 'pair' ? 'lanPairing' : 'lanRunningNow')}{' '}
        {lan.busy === 'sync' && <progress max={1} value={lan.progress} />}
      </p>
    );
  }
  if (lan.problem) {
    return (
      <p className="sync-status" role="alert" data-testid="sync-problem">
        {t(PROBLEMS[lan.problem])}{' '}
        {lan.problem === 'interrupted' && (
          <button className="btn small" onClick={() => void lan.syncNow()} data-testid="sync-again">
            {t('tryAgain')}
          </button>
        )}
      </p>
    );
  }
  if (lan.receipt) {
    const { name, received, sent } = lan.receipt;
    return (
      <p className="sync-status" role="status" data-testid="sync-receipt">
        {t('lanReceipt', { name, changes: t('lanChanges', { n: received }), sent })}
      </p>
    );
  }
  return null;
}

export function HomeSync() {
  const { t, lan } = useApp();
  if (!lan?.computer) return null;
  return (
    <div className="home-sync">
      <button className="btn ghost small" onClick={() => void lan.syncNow()} disabled={lan.busy !== null} data-testid="home-sync">
        {t('lanNow')}
      </button>
      <SyncStatus lan={lan} />
    </div>
  );
}

export function SyncSettings() {
  const { lan } = useApp();
  if (!lan) return null;
  return (
    <>
      {lan.canAnswer && <AnswerSection lan={lan} />}
      <AskSection lan={lan} />
    </>
  );
}

function useWhen() {
  const { t, settings } = useApp();
  return (at: number | null) =>
    at === null ? t('lanNever') : t('lanLast', { when: new Date(at).toLocaleString(settings.language === 'da' ? 'da-DK' : 'en-GB', { dateStyle: 'medium', timeStyle: 'short' }) });
}

/** The question before a paired device is forgotten. */
function RemoveLink({ name, onClose, onRemove }: { name: string; onClose: () => void; onRemove: () => void }) {
  const { t } = useApp();
  return (
    <Dialog
      testId="sync-remove-ask"
      title={t('lanRemove')}
      onClose={onClose}
      actions={
        <button
          type="button"
          className="btn danger"
          onClick={() => {
            onClose();
            onRemove();
          }}
          data-testid="sync-remove-yes"
        >
          {t('lanRemove')}
        </button>
      }
    >
      <p>{t('lanRemoveAsk', { name })}</p>
    </Dialog>
  );
}

function AnswerSection({ lan }: { lan: LanSync }) {
  const { t } = useApp();
  const when = useWhen();
  const [removing, setRemoving] = useState<{ link: string; name: string }>();
  return (
    <section className="panel" data-testid="sync-answer">
      <h2>{t('lanTitle')}</h2>
      <p className="muted small">{t('lanHint')}</p>
      <label className="field-row">
        <span>{t('lanOn')}</span>
        <input type="checkbox" checked={lan.on} onChange={(e) => void lan.setOn(e.target.checked)} data-testid="sync-on" />
      </label>
      {lan.on && lan.listenFailed && (
        <p role="alert" data-testid="sync-listen-failed">
          {t('lanListenFailed')}
        </p>
      )}
      {lan.on && lan.listening && (
        <>
          <p data-testid="sync-address">
            {lan.listening.address ? t('lanAddress', { address: lan.listening.address, port: lan.listening.port }) : t('lanNoNetwork')}
          </p>
          <p>
            <button className="btn" onClick={lan.addDevice} data-testid="sync-add">
              {t('lanAddDevice')}
            </button>
          </p>
          {lan.code && (
            <Dialog testId="sync-code-box" title={t('lanAddDevice')} onClose={lan.stopAdding}>
              <div className="sync-code">
                <p>{t('lanEnterCode')}</p>
                <p className="sync-code-digits" data-testid="sync-code">
                  {lan.code.code.slice(0, 3)} {lan.code.code.slice(3)}
                </p>
                <p className="muted small">{t('lanCodeExpires')}</p>
              </div>
            </Dialog>
          )}
        </>
      )}
      {lan.devices.length > 0 && (
        <>
          <h3>{t('lanDevices')}</h3>
          <ul className="author-list" data-testid="sync-devices">
            {lan.devices.map((d) => (
              <li key={d.link}>
                <span>
                  {d.name} <span className="muted small">{when(d.lastSynced)}</span>
                </span>
                <button className="btn ghost" onClick={() => setRemoving(d)} data-testid="sync-remove">
                  {t('lanRemove')}
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
      {removing && (
        <RemoveLink
          name={removing.name}
          onClose={() => setRemoving(undefined)}
          onRemove={() => void lan.removeDevice(removing.link)}
        />
      )}
    </section>
  );
}

function AskSection({ lan }: { lan: LanSync }) {
  const { t } = useApp();
  const when = useWhen();
  const [address, setAddress] = useState('');
  const [code, setCode] = useState('');
  const [editing, setEditing] = useState(false);
  const [open, setOpen] = useState(false);
  const [forgetting, setForgetting] = useState(false);
  const computer = lan.computer;
  const closePair = () => {
    setOpen(false);
    setAddress('');
    setCode('');
  };

  async function connect() {
    if (await lan.pairWith(address, code)) closePair();
  }

  return (
    <section className="panel" data-testid="sync-ask">
      <h2>{t('lanComputerTitle')}</h2>
      {computer ? (
        <>
          <p data-testid="sync-computer">
            <strong>{computer.name}</strong>{' '}
            <span className="muted small">
              {computer.address} · {when(computer.lastSynced)}
            </span>
          </p>
          <div className="row-actions">
            <button className="btn primary" onClick={() => void lan.syncNow()} disabled={lan.busy !== null} data-testid="sync-now">
              {t('lanNow')}
            </button>
            <button
              className="btn ghost"
              onClick={() => {
                setAddress(computer.address);
                setEditing(true);
              }}
              data-testid="sync-change-address"
            >
              {t('lanChangeAddress')}
            </button>
            <button className="btn ghost" onClick={() => setForgetting(true)} disabled={lan.busy !== null} data-testid="sync-forget">
              {t('lanRemove')}
            </button>
          </div>
          {editing && (
            <Dialog
              testId="sync-address-dialog"
              title={t('lanChangeAddress')}
              dirty={address !== computer.address}
              onClose={() => setEditing(false)}
              onSubmit={() => void lan.setAddress(address).then((ok) => ok && setEditing(false))}
              actions={
                <button type="submit" className="btn primary" data-testid="sync-save-address">
                  {t('lanSave')}
                </button>
              }
            >
              <input type="text" value={address} onChange={(e) => setAddress(e.target.value)} inputMode="decimal" aria-label={t('lanAddressLabel')} data-testid="sync-new-address" />
              <SyncStatus lan={lan} />
            </Dialog>
          )}
          {forgetting && <RemoveLink name={computer.name} onClose={() => setForgetting(false)} onRemove={() => void lan.forgetComputer()} />}
        </>
      ) : (
        <>
          <p>
            <button className="btn ghost" onClick={() => setOpen(true)} data-testid="sync-ask-open">
              {t(lan.canAnswer ? 'lanAskOpen' : 'lanPairOpen')}
            </button>
          </p>
          {open && (
            <Dialog
              testId="sync-pair-dialog"
              title={t('lanPair')}
              dirty={address.trim() !== '' || code !== ''}
              onClose={closePair}
              onSubmit={() => {
                if (lan.busy === null && code.length === 6 && address.trim()) void connect();
              }}
              actions={
                <button type="submit" className="btn primary" disabled={lan.busy !== null || code.length !== 6 || !address.trim()} data-testid="sync-pair">
                  {t('lanPair')}
                </button>
              }
            >
              <p className="muted small">{t('lanPairHint')}</p>
              <label className="field-row">
                <span>{t('lanAddressLabel')}</span>
                <input type="text" value={address} onChange={(e) => setAddress(e.target.value)} inputMode="decimal" placeholder="192.168.1.20" autoComplete="off" spellCheck={false} data-testid="sync-host" />
              </label>
              <label className="field-row">
                <span>{t('lanCodeLabel')}</span>
                <input type="text" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} inputMode="numeric" autoComplete="off" data-testid="sync-code-input" />
              </label>
              <SyncStatus lan={lan} />
            </Dialog>
          )}
        </>
      )}
      {/* an open dialog shows the state itself */}
      {!open && !editing && <SyncStatus lan={lan} />}
    </section>
  );
}

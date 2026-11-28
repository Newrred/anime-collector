import { useEffect, useRef, useState } from 'react';
import { useAuthSession } from '../../../hooks/useAuthSession.js';
import { isPrivateUserImage, privateImageTransfer, privateImageUiEnabled } from '../runtime/platformPrivateImages.js';
import { getPlatformMemoryRuntime } from '../runtime/platformMemoryRuntime.js';
import MemoryCardPreview from './MemoryCardPreview.jsx';

// All list surfaces share this queue; transfer validates ownership before cache reuse.
const waiting = [];
let running = 0;
function drain() {
  while (running < 4 && waiting.length) {
    const task = waiting.shift();
    if (task.signal.aborted) { task.resolve(null); continue; }
    running++;
    Promise.resolve().then(task.read).then(task.resolve, task.reject).finally(() => { running--; drain(); });
  }
}
function queuedRead(read, signal) {
  return new Promise((resolve, reject) => {
    const task = { read, signal, resolve, reject };
    const cancel = () => { const i = waiting.indexOf(task); if (i >= 0) { waiting.splice(i, 1); resolve(null); } };
    signal.addEventListener('abort', cancel, { once: true });
    task.resolve = value => { signal.removeEventListener('abort', cancel); resolve(value); };
    task.reject = error => { signal.removeEventListener('abort', cancel); reject(error); };
    waiting.push(task); drain();
  });
}

export default function PrivateMemoryCardPreview({ runtime, bundle, locale = "en", children, ...props }) {
  const { user } = useAuthSession();
  const element = useRef(null), [remote, setRemote] = useState(null);
  const [failure, setFailure] = useState(null);
  const owner = bundle?.card.ownerId, asset = bundle?.asset;
  const eligible = privateImageUiEnabled() && props.visual?.kind === 'MISSING' && isPrivateUserImage(asset)
    && owner === `account:${user?.id}` && asset.sync?.syncState === 'SYNCED' && asset.sync.remoteVersion > 0;
  const key = `${owner}:${bundle?.card.id}:${asset?.id}:${asset?.sync?.remoteVersion}:${user?.id}`;
  useEffect(() => {
    if (!eligible) return;
    let active = true, objectUrl = null, started = false;
    const abort = new AbortController(); let timer;
    const start = () => {
      if (started) return; started = true;
      queuedRead(async () => {
        timer = setTimeout(() => abort.abort(), 30000);
        const activeRuntime = runtime || await getPlatformMemoryRuntime();
        return privateImageTransfer(activeRuntime, bundle).read(abort.signal, 'thumb');
      }, abort.signal).then(blob => {
        if (!active || abort.signal.aborted || !blob) return;
        objectUrl = URL.createObjectURL(blob); setRemote({ key, url: objectUrl });
      }).catch(error => {
        if (active) setFailure({ key, copyUnavailable: error?.code === 'PRIVATE_IMAGE_COPY_UNAVAILABLE' });
      })
        .finally(() => clearTimeout(timer));
    };
    const observer = typeof IntersectionObserver === 'function' ? new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) { observer.disconnect(); start(); }
    }, { rootMargin: '160px' }) : null;
    if (observer && element.current) observer.observe(element.current); else start();
    return () => { active = false; observer?.disconnect(); abort.abort(); clearTimeout(timer); if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [eligible, key, runtime]);
  const visual = eligible && remote?.key === key ? { kind: 'IMAGE', src: remote.url, alt: props.title } : props.visual;
  let missingLabel = props.missingLabel;
  if (eligible && remote?.key !== key) {
    missingLabel = locale === 'ko' ? '사진 불러오는 중…' : 'Loading photo…';
    if (failure?.key === key) {
      missingLabel = failure.copyUnavailable
        ? (locale === 'ko' ? '계정에 저장된 사진이 없어요' : 'Photo not saved to account')
        : (locale === 'ko' ? '사진을 불러오지 못했어요' : 'Could not load photo');
    }
  }
  if (children) return children({ visual, missingLabel, elementRef: element });
  return <MemoryCardPreview {...props} visual={visual} missingLabel={missingLabel} elementRef={element} />;
}

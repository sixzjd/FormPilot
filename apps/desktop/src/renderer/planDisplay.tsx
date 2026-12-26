import React, { useEffect, useState } from 'react';
import { normalizeFormUrl } from '../../../../packages/core/src/patterns';

export function pastedLinks(text: string) {
  const matches = text.match(/https:\/\/[^\s<>"'，。！？、；：【】「」《》（）\u200b]+/gi) || [];
  return [...new Set(matches.map(raw => raw.replace(/[.,;:!?\])}]+$/, '')).filter(raw => {
    if (raw.length > 2048 || normalizeFormUrl(raw).platform === 'unknown') return false;
    const u = new URL(raw);
    return !u.username && !u.password && !u.port;
  }))];
}

export function clockText(ms: number) {
  const seconds = Math.max(0, Math.ceil(ms / 1000));
  return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
    .map(n => String(n).padStart(2, '0')).join(':');
}

export function Countdown({target, awake}: {target:number; awake:boolean}) {
  const [now,setNow] = useState(Date.now);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(timer);
  }, []);
  return <section className="countdown">
    <div>距离设定开放时间</div>
    <strong role="timer">{clockText(target-now)}</strong>
    <time>{new Date(target).toLocaleString('zh-CN', {hour12:false})}</time>
    {awake && <div className="awake">已开启防休眠</div>}
  </section>;
}

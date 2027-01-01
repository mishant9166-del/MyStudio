import type { TimeState, TimeStyle } from '../../context/TimeContext';

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  radius: number
) {
  if (ctx.roundRect) {
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, radius);
    ctx.closePath();
    return;
  }
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function formatClockTime(format: '12hr' | '24hr', showSeconds: boolean, dateFormat?: string): string {
  const now = new Date();
  let hours = now.getHours();
  const ampm = hours >= 12 ? 'PM' : 'AM';
  if (format === '12hr') {
    hours = hours % 12;
    if (hours === 0) hours = 12;
  }
  const hStr = hours.toString().padStart(2, '0');
  const mStr = now.getMinutes().toString().padStart(2, '0');
  const sStr = now.getSeconds().toString().padStart(2, '0');
  let res = showSeconds ? `${hStr}:${mStr}:${sStr}` : `${hStr}:${mStr}`;
  if (format === '12hr') res += ` ${ampm}`;

  if (dateFormat && dateFormat !== 'Do not show' && dateFormat !== 'No date') {
    const dd = now.getDate().toString().padStart(2, '0');
    const mm = (now.getMonth() + 1).toString().padStart(2, '0');
    const yyyy = now.getFullYear().toString();
    const yy = yyyy.slice(-2);
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const mon = months[now.getMonth()] || '';
    let dateStr = '';
    if (dateFormat === '31/12') dateStr = `${dd}/${mm}`;
    else if (dateFormat === '31 Dec') dateStr = `${now.getDate()} ${mon}`;
    else if (dateFormat === '31/12/26' || dateFormat === 'DD/MM/YY') dateStr = `${dd}/${mm}/${yy}`;
    else if (dateFormat === 'MM/DD/YY') dateStr = `${mm}/${dd}/${yy}`;
    else if (dateFormat === 'DD/MM/YYYY') dateStr = `${dd}/${mm}/${yyyy}`;
    else if (dateFormat === 'MM/DD/YYYY') dateStr = `${mm}/${dd}/${yyyy}`;
    if (dateStr) {
      res = `${dateStr}  ${res}`;
    }
  }

  return res;
}

export function formatTimeHMS(totalMs: number): string {
  const totalSeconds = Math.max(0, Math.floor(totalMs / 1000));
  const h = Math.floor(totalSeconds / 3600);
  const m = Math.floor((totalSeconds % 3600) / 60);
  const s = totalSeconds % 60;
  return `${h.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
}

export function parseTimeToMs(timeStr: string): number {
  const cleaned = timeStr.trim().replace(/[^0-9:]/g, '');
  if (!cleaned) return 0;

  if (cleaned.includes(':')) {
    const parts = cleaned.split(':').map(p => parseInt(p, 10) || 0);
    if (parts.length >= 3) {
      const [h, m, s] = parts;
      return (h * 3600 + m * 60 + s) * 1000;
    }
    if (parts.length === 2) {
      const [m, s] = parts;
      return (m * 60 + s) * 1000;
    }
    if (parts.length === 1) {
      return parts[0] * 1000;
    }
  } else {
    // Digits only
    if (cleaned.length === 6) {
      const h = parseInt(cleaned.slice(0, 2), 10) || 0;
      const m = parseInt(cleaned.slice(2, 4), 10) || 0;
      const s = parseInt(cleaned.slice(4, 6), 10) || 0;
      return (h * 3600 + m * 60 + s) * 1000;
    }
    if (cleaned.length === 4) {
      const m = parseInt(cleaned.slice(0, 2), 10) || 0;
      const s = parseInt(cleaned.slice(2, 4), 10) || 0;
      return (m * 60 + s) * 1000;
    }
    const num = parseInt(cleaned, 10) || 0;
    return num * 1000;
  }
  return 0;
}

const SEG_MAP: Record<string, boolean[]> = {
  '0': [true, true, true, true, true, true, false],
  '1': [false, true, true, false, false, false, false],
  '2': [true, true, false, true, true, false, true],
  '3': [true, true, true, true, false, false, true],
  '4': [false, true, true, false, false, true, true],
  '5': [true, false, true, true, false, true, true],
  '6': [true, false, true, true, true, true, true],
  '7': [true, true, true, false, false, false, false],
  '8': [true, true, true, true, true, true, true],
  '9': [true, true, true, true, false, true, true]
};

function draw7SegmentDigit(
  ctx: CanvasRenderingContext2D,
  char: string,
  x: number,
  y: number,
  w: number,
  h: number,
  color: string
) {
  const segs = SEG_MAP[char];
  if (!segs) return;
  const t = Math.max(2, Math.round(w * 0.16));

  ctx.fillStyle = color;

  // a (top)
  if (segs[0]) ctx.fillRect(x + t, y, w - 2 * t, t);

  // b (top-right)
  if (segs[1]) ctx.fillRect(x + w - t, y + t, t, (h - 3 * t) / 2);

  // c (bottom-right)
  if (segs[2]) ctx.fillRect(x + w - t, y + t * 2 + (h - 3 * t) / 2, t, (h - 3 * t) / 2);

  // d (bottom)
  if (segs[3]) ctx.fillRect(x + t, y + h - t, w - 2 * t, t);

  // e (bottom-left)
  if (segs[4]) ctx.fillRect(x, y + t * 2 + (h - 3 * t) / 2, t, (h - 3 * t) / 2);

  // f (top-left)
  if (segs[5]) ctx.fillRect(x, y + t, t, (h - 3 * t) / 2);

  // g (middle)
  if (segs[6]) ctx.fillRect(x + t, y + t + (h - 3 * t) / 2, w - 2 * t, t);
}

export interface TimeOverlayBounds {
  type: 'clock' | 'stopwatch' | 'timer';
  x: number;
  y: number;
  w: number;
  h: number;
}

export let activeTimeOverlayBounds: TimeOverlayBounds[] = [];

interface OverlayItem {
  type: 'clock' | 'stopwatch' | 'timer';
  text: string;
  icon?: string;
  scale: number;
  style: TimeStyle;
  color: string;
  position: string;
  x?: number;
  y?: number;
}

export const drawTimeOverlays = (
  ctx: CanvasRenderingContext2D,
  state: TimeState,
  canvasWidth: number = 1920,
  canvasHeight: number = 1080,
  updateBounds: boolean = true
) => {
  const items: OverlayItem[] = [];
  if (updateBounds) {
    activeTimeOverlayBounds = [];
  }

  if (state.clock.enabled) {
    items.push({
      type: 'clock',
      text: formatClockTime(state.clock.format, state.clock.showSeconds, state.clock.dateFormat),
      scale: state.clock.scale,
      style: state.clock.style,
      color: state.clock.color,
      position: state.clock.position,
      x: state.clock.x,
      y: state.clock.y
    });
  }

  if (state.stopwatch.enabled) {
    items.push({
      type: 'stopwatch',
      text: formatTimeHMS(state.stopwatch.elapsedMs),
      icon: '↑',
      scale: state.stopwatch.scale,
      style: state.stopwatch.style,
      color: state.stopwatch.color,
      position: state.stopwatch.position,
      x: state.stopwatch.x,
      y: state.stopwatch.y
    });
  }

  if (state.timer.enabled) {
    items.push({
      type: 'timer',
      text: formatTimeHMS(state.timer.remainingMs),
      icon: '↓',
      scale: state.timer.scale,
      style: state.timer.style,
      color: state.timer.color,
      position: state.timer.position,
      x: state.timer.x,
      y: state.timer.y
    });
  }

  if (items.length === 0) return;

  const cornerYOffsets: Record<string, number> = {
    'top-left': 48,
    'top-right': 48,
    'bottom-left': 48,
    'bottom-right': 48,
    'center': 0
  };

  ctx.save();

  for (const item of items) {
    const fontSize = Math.max(16, item.scale * 1.3);

    // ================= 1. FLIP TILES STYLE =================
    if (item.style === 'tiles' || (item.type === 'timer' && item.style === 'badge-red')) {
      const tileW = Math.round(fontSize * 0.72);
      const tileH = Math.round(fontSize * 1.15);
      const colonW = Math.round(fontSize * 0.35);
      const spaceW = Math.round(fontSize * 0.5);
      const iconW = item.icon ? Math.round(fontSize * 0.65) : 0;
      const gap = 5;

      const chars = item.text.split('');
      let totalW = iconW > 0 ? iconW + gap : 0;
      for (const ch of chars) {
        if (ch === ':') totalW += colonW + gap;
        else if (ch === ' ' || ch === '/') totalW += spaceW + gap;
        else totalW += tileW + gap;
      }
      totalW -= gap;
      const totalH = tileH;

      let x = 48;
      let y = 48;

      if (item.x !== undefined && item.y !== undefined) {
        x = item.x;
        y = item.y;
      } else {
        if (item.position === 'top-left') {
          x = 48;
          y = cornerYOffsets['top-left'];
          cornerYOffsets['top-left'] += totalH + 16;
        } else if (item.position === 'top-right') {
          x = canvasWidth - 48 - totalW;
          y = cornerYOffsets['top-right'];
          cornerYOffsets['top-right'] += totalH + 16;
        } else if (item.position === 'bottom-left') {
          x = 48;
          y = canvasHeight - cornerYOffsets['bottom-left'] - totalH;
          cornerYOffsets['bottom-left'] += totalH + 16;
        } else if (item.position === 'bottom-right') {
          x = canvasWidth - 48 - totalW;
          y = canvasHeight - cornerYOffsets['bottom-right'] - totalH;
          cornerYOffsets['bottom-right'] += totalH + 16;
        } else if (item.position === 'center') {
          x = (canvasWidth - totalW) / 2;
          y = (canvasHeight - totalH) / 2 + cornerYOffsets['center'];
          cornerYOffsets['center'] += totalH + 16;
        }
      }

      // Record bounding box for interactive dragging
      if (updateBounds) {
        activeTimeOverlayBounds.push({
          type: item.type,
          x,
          y,
          w: totalW,
          h: totalH
        });
      }

      let curX = x;

      // Draw icon if present
      if (item.icon && iconW > 0) {
        ctx.save();
        ctx.fillStyle = item.color;
        ctx.font = `bold ${Math.round(fontSize * 0.8)}px sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(item.icon, curX + iconW / 2, y + totalH / 2);
        ctx.restore();
        curX += iconW + gap;
      }

      for (const ch of chars) {
        if (ch === ':') {
          ctx.save();
          ctx.fillStyle = item.color;
          const dotRadius = Math.max(2, Math.round(fontSize * 0.08));
          ctx.beginPath();
          ctx.arc(curX + colonW / 2, y + totalH * 0.35, dotRadius, 0, Math.PI * 2);
          ctx.arc(curX + colonW / 2, y + totalH * 0.65, dotRadius, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
          curX += colonW + gap;
        } else if (ch === ' ' || ch === '/') {
          ctx.save();
          ctx.fillStyle = item.color;
          ctx.font = `bold ${Math.round(fontSize * 0.8)}px sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(ch, curX + spaceW / 2, y + totalH / 2);
          ctx.restore();
          curX += spaceW + gap;
        } else {
          // Digit Tile
          const r = Math.max(3, Math.round(tileW * 0.16));
          ctx.save();
          ctx.shadowColor = 'rgba(0, 0, 0, 0.4)';
          ctx.shadowBlur = 8;
          ctx.shadowOffsetY = 3;
          ctx.fillStyle = item.color;
          roundRect(ctx, curX, y, tileW, totalH, r);
          ctx.fill();
          ctx.restore();

          // Flip center seam
          ctx.save();
          ctx.strokeStyle = 'rgba(0, 0, 0, 0.25)';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(curX, y + totalH / 2);
          ctx.lineTo(curX + tileW, y + totalH / 2);
          ctx.stroke();
          ctx.restore();

          // White Digit
          ctx.save();
          ctx.fillStyle = '#ffffff';
          ctx.font = `bold ${Math.round(fontSize * 0.85)}px "SF Pro Display", -apple-system, sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(ch, curX + tileW / 2, y + totalH / 2 + 1);
          ctx.restore();

          curX += tileW + gap;
        }
      }
      continue;
    }

    // ================= 2. DIGITAL 7-SEGMENT LED STYLE =================
    if (item.style === 'digital') {
      const digW = Math.round(fontSize * 0.6);
      const digH = Math.round(fontSize * 1.05);
      const colonW = Math.round(fontSize * 0.3);
      const spaceW = Math.round(fontSize * 0.5);
      const iconW = item.icon ? Math.round(fontSize * 0.6) : 0;
      const gap = Math.round(fontSize * 0.15);

      const chars = item.text.split('');
      let totalW = iconW > 0 ? iconW + gap : 0;
      for (const ch of chars) {
        if (ch === ':') totalW += colonW + gap;
        else if (ch === ' ' || ch === '/') totalW += spaceW + gap;
        else totalW += digW + gap;
      }
      totalW -= gap;
      const totalH = digH + 16;
      const padX = 12;
      const boxW = totalW + padX * 2;

      let x = 48;
      let y = 48;

      if (item.x !== undefined && item.y !== undefined) {
        x = item.x;
        y = item.y;
      } else {
        if (item.position === 'top-left') {
          x = 48;
          y = cornerYOffsets['top-left'];
          cornerYOffsets['top-left'] += totalH + 16;
        } else if (item.position === 'top-right') {
          x = canvasWidth - 48 - boxW;
          y = cornerYOffsets['top-right'];
          cornerYOffsets['top-right'] += totalH + 16;
        } else if (item.position === 'bottom-left') {
          x = 48;
          y = canvasHeight - cornerYOffsets['bottom-left'] - totalH;
          cornerYOffsets['bottom-left'] += totalH + 16;
        } else if (item.position === 'bottom-right') {
          x = canvasWidth - 48 - boxW;
          y = canvasHeight - cornerYOffsets['bottom-right'] - totalH;
          cornerYOffsets['bottom-right'] += totalH + 16;
        } else if (item.position === 'center') {
          x = (canvasWidth - boxW) / 2;
          y = (canvasHeight - totalH) / 2 + cornerYOffsets['center'];
          cornerYOffsets['center'] += totalH + 16;
        }
      }

      // Record bounding box for interactive dragging
      if (updateBounds) {
        activeTimeOverlayBounds.push({
          type: item.type,
          x,
          y,
          w: boxW,
          h: totalH
        });
      }

      let curX = x + padX;
      const startY = y + 8;

      if (item.icon && iconW > 0) {
        ctx.save();
        ctx.fillStyle = item.color;
        ctx.font = `bold ${Math.round(fontSize * 0.8)}px sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(item.icon, curX + iconW / 2, startY + digH / 2);
        ctx.restore();
        curX += iconW + gap;
      }

      for (let i = 0; i < chars.length; i++) {
        const ch = chars[i];
        if (ch === ':') {
          ctx.save();
          ctx.fillStyle = item.color;
          const dotRadius = Math.max(2, Math.round(fontSize * 0.08));
          ctx.beginPath();
          ctx.arc(curX + colonW / 2, startY + digH * 0.35, dotRadius, 0, Math.PI * 2);
          ctx.arc(curX + colonW / 2, startY + digH * 0.65, dotRadius, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
          curX += colonW + gap;
        } else if (ch === ' ' || ch === '/') {
          ctx.save();
          ctx.fillStyle = item.color;
          ctx.font = `bold ${Math.round(fontSize * 0.8)}px sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(ch, curX + spaceW / 2, startY + digH / 2);
          ctx.restore();
          curX += spaceW + gap;
        } else if ((ch === 'A' || ch === 'P') && chars[i + 1] === 'M') {
          const ampm = `${ch}M`;
          i++; // skip 'M'
          ctx.save();
          ctx.fillStyle = item.color;
          ctx.font = `bold ${Math.round(digH * 0.45)}px "SF Pro Display", -apple-system, sans-serif`;
          ctx.textBaseline = 'bottom';
          ctx.fillText(ampm, curX, startY + digH);
          const ampmW = ctx.measureText(ampm).width;
          ctx.restore();
          curX += ampmW + gap;
        } else {
          ctx.save();
          ctx.shadowColor = item.color;
          ctx.shadowBlur = 4;
          draw7SegmentDigit(ctx, ch, curX, startY, digW, digH, item.color);
          ctx.restore();
          curX += digW + gap;
        }
      }
      continue;
    }

    // ================= 3. STANDARD BADGE / CLEAN STYLES =================
    ctx.font = `bold ${fontSize}px "SF Pro Display", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, monospace`;
    ctx.textBaseline = 'middle';

    const fullText = item.icon ? `${item.icon} ${item.text}` : item.text;
    const textWidth = ctx.measureText(fullText).width;
    const paddingX = Math.round(fontSize * 0.6);
    const paddingY = Math.round(fontSize * 0.35);
    const boxWidth = textWidth + paddingX * 2;
    const boxHeight = fontSize + paddingY * 2;
    const radius = Math.min(12, boxHeight * 0.25);

    let x = 48;
    let y = 48;

    if (item.x !== undefined && item.y !== undefined) {
      x = item.x;
      y = item.y;
    } else {
      if (item.position === 'top-left') {
        x = 48;
        y = cornerYOffsets['top-left'];
        cornerYOffsets['top-left'] += boxHeight + 16;
      } else if (item.position === 'top-right') {
        x = canvasWidth - 48 - boxWidth;
        y = cornerYOffsets['top-right'];
        cornerYOffsets['top-right'] += boxHeight + 16;
      } else if (item.position === 'bottom-left') {
        x = 48;
        y = canvasHeight - cornerYOffsets['bottom-left'] - boxHeight;
        cornerYOffsets['bottom-left'] += boxHeight + 16;
      } else if (item.position === 'bottom-right') {
        x = canvasWidth - 48 - boxWidth;
        y = canvasHeight - cornerYOffsets['bottom-right'] - boxHeight;
        cornerYOffsets['bottom-right'] += boxHeight + 16;
      } else if (item.position === 'center') {
        x = (canvasWidth - boxWidth) / 2;
        y = (canvasHeight - boxHeight) / 2 + cornerYOffsets['center'];
        cornerYOffsets['center'] += boxHeight + 16;
      }
    }

    if (updateBounds) {
      activeTimeOverlayBounds.push({
        type: item.type,
        x,
        y,
        w: boxWidth,
        h: boxHeight
      });
    }

    let bgColor = 'transparent';
    let textColor = item.color || '#ffffff';
    let borderColor: string | null = null;

    if (item.style === 'outline') {
      borderColor = item.color || '#00B4FF';
      textColor = item.color || '#ffffff';
    } else if (item.style === 'badge-red') {
      bgColor = item.color || '#EF5350';
      textColor = '#ffffff';
    } else if (item.style === 'badge-blue') {
      bgColor = item.color || '#00B4FF';
      textColor = '#ffffff';
    } else if (item.style === 'badge-green') {
      bgColor = item.color || '#81C784';
      textColor = '#ffffff';
    } else {
      bgColor = 'transparent';
      textColor = item.color || '#ffffff';
    }

    // Draw background badge
    ctx.save();
    if (bgColor !== 'transparent') {
      ctx.shadowColor = 'rgba(0, 0, 0, 0.4)';
      ctx.shadowBlur = 8;
      ctx.shadowOffsetX = 0;
      ctx.shadowOffsetY = 3;
      ctx.fillStyle = bgColor;
      roundRect(ctx, x, y, boxWidth, boxHeight, radius);
      ctx.fill();
    }

    if (borderColor) {
      ctx.strokeStyle = borderColor;
      ctx.lineWidth = 2;
      roundRect(ctx, x, y, boxWidth, boxHeight, radius);
      ctx.stroke();
    }
    ctx.restore();

    // Draw text with subtle drop shadow
    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.5)';
    ctx.shadowBlur = 4;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 1;
    ctx.fillStyle = textColor;
    ctx.fillText(fullText, x + paddingX, y + boxHeight / 2);
    ctx.restore();
  }

  ctx.restore();
};

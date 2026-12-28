import React, { useEffect, useState } from 'react';
import { AlertTriangle, Image as ImageIcon, Trash2, Save, RotateCcw } from 'lucide-react';
import {
  computeContentEndUs,
  createDefaultEndScreen,
  formatTimeUs,
  OVERLAY_FONT_CSS_STACK,
  type EditorProject,
  type EndScreenConfig,
} from '../../../../shared/editor/browser';

interface Props {
  project: EditorProject;
  onChange: (config: EndScreenConfig) => void;
  onSeek: (timeUs: number) => void;
  onStatus: (message: string) => void;
  onError: (message: string) => void;
}

export const EndScreenPanel: React.FC<Props> = ({
  project,
  onChange,
  onSeek,
  onStatus,
  onError,
}) => {
  const cfg = project.endScreen ?? createDefaultEndScreen({ enabled: false });
  const contentEndUs = computeContentEndUs(project);
  const [missingFiles, setMissingFiles] = useState<string[]>([]);

  const overlappingTitles = (project.textOverlays ?? []).filter(
    (ov) => ov.timelineStartUs + ov.durationUs > contentEndUs
  );

  useEffect(() => {
    if (!cfg.enabled) {
      setMissingFiles([]);
      return;
    }
    const paths = [cfg.bgImagePath, cfg.logoPath].filter((p): p is string => Boolean(p));
    if (paths.length === 0) {
      setMissingFiles([]);
      return;
    }
    window.electronAPI?.editorEndScreenCheckFiles?.(paths).then((res) => {
      setMissingFiles(res?.missing ?? []);
    }).catch(() => {});
  }, [cfg.enabled, cfg.bgImagePath, cfg.logoPath]);

  const update = (patch: Partial<EndScreenConfig>) => {
    onChange({ ...cfg, ...patch });
  };

  const handlePickImage = async (role: 'background' | 'logo') => {
    const res = await window.electronAPI?.editorEndScreenPickImage?.(role);
    if (!res || res.canceled) return;
    if (!res.ok || !res.filePath) {
      onError(res.error || `Could not pick ${role} image.`);
      return;
    }
    if (role === 'background') update({ bgImagePath: res.filePath });
    else update({ logoPath: res.filePath });
    onStatus(`Copied ${role} image to permanent EndScreenAssets folder`);
  };

  const handleSaveDefault = async () => {
    const res = await window.electronAPI?.editorEndScreenSaveDefault?.(cfg);
    if (res?.ok) onStatus('Saved as default end screen for new videos');
    else onError(res?.error || 'Could not save default end screen.');
  };

  const handleLoadDefault = async () => {
    const res = await window.electronAPI?.editorEndScreenGetDefault?.();
    if (res?.ok && res.config) {
      onChange({ ...createDefaultEndScreen(), ...res.config });
      onStatus('Applied saved default end screen');
    } else {
      onStatus('No saved default end screen found yet');
    }
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col overflow-y-auto p-3 space-y-3 text-[11px] text-[#1F2937]">
      <label className="flex items-center justify-between gap-2 p-2 rounded-[8px] border border-[#E2E6EC] bg-[#F8FAFC] cursor-pointer">
        <span className="font-semibold text-[11.5px]">Enable End Screen</span>
        <input
          type="checkbox"
          checked={cfg.enabled}
          onChange={(e) => update({ enabled: e.target.checked })}
          className="accent-[#1D5FE0]"
        />
      </label>

      {missingFiles.length > 0 && (
        <div className="p-2 rounded-[8px] bg-red-50 border border-red-200 text-red-700 text-[10px] space-y-1">
          <div className="flex items-center gap-1 font-semibold">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            Missing image file(s) — export blocked
          </div>
          {missingFiles.map((f) => (
            <div key={f} className="font-mono break-all text-[9.5px]">{f}</div>
          ))}
        </div>
      )}

      {cfg.enabled && (
        <>
          <div className="flex items-center justify-between text-[10.5px] text-[#6B7280]">
            <span>Starts after last clip:</span>
            <button
              type="button"
              onClick={() => onSeek(contentEndUs)}
              className="font-mono font-semibold text-[#1D5FE0] hover:underline cursor-pointer"
            >
              {formatTimeUs(contentEndUs)}
            </button>
          </div>

          {overlappingTitles.length > 0 && (
            <div className="p-2 rounded-[8px] bg-amber-50 border border-amber-200 text-amber-800 text-[10px]">
              {overlappingTitles.length} title(s) extend past the last clip and will remain visible over the end screen.
            </div>
          )}

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-[10px] font-semibold text-[#6B7280] mb-0.5">Length (s)</label>
              <input
                type="number"
                min={1}
                max={15}
                step={0.5}
                value={Number((cfg.durationUs / 1_000_000).toFixed(1))}
                onChange={(e) => {
                  const sec = Math.max(1, Math.min(15, Number(e.target.value) || 4));
                  const nextDurUs = Math.round(sec * 1_000_000);
                  update({ durationUs: nextDurUs, fadeInUs: Math.min(cfg.fadeInUs, nextDurUs) });
                }}
                className="w-full h-7 px-2 rounded-[6px] border border-[#E2E6EC] bg-white tabular-nums"
              />
            </div>
            <div>
              <label className="block text-[10px] font-semibold text-[#6B7280] mb-0.5">Fade In (s)</label>
              <input
                type="number"
                min={0}
                max={Math.round((cfg.durationUs / 1_000_000) * 10) / 10}
                step={0.1}
                value={Number((cfg.fadeInUs / 1_000_000).toFixed(1))}
                onChange={(e) => {
                  const sec = Math.max(0, Math.min(cfg.durationUs / 1_000_000, Number(e.target.value) || 0));
                  update({ fadeInUs: Math.round(sec * 1_000_000) });
                }}
                className="w-full h-7 px-2 rounded-[6px] border border-[#E2E6EC] bg-white tabular-nums"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="block text-[10px] font-semibold text-[#6B7280]">Heading (English / Hindi)</label>
            <input
              type="text"
              value={cfg.heading ?? ''}
              placeholder="e.g. धन्यवाद / Thanks for watching!"
              style={{ fontFamily: OVERLAY_FONT_CSS_STACK }}
              onChange={(e) => update({ heading: e.target.value })}
              className="w-full h-8 px-2 rounded-[6px] border border-[#E2E6EC] bg-white"
            />
            <label className="block text-[10px] font-semibold text-[#6B7280]">Subtext</label>
            <textarea
              rows={2}
              value={cfg.subtext ?? ''}
              placeholder="e.g. Like, Share & Subscribe"
              style={{ fontFamily: OVERLAY_FONT_CSS_STACK }}
              onChange={(e) => update({ subtext: e.target.value })}
              className="w-full px-2 py-1 rounded-[6px] border border-[#E2E6EC] bg-white resize-none"
            />
          </div>

          <div className="grid grid-cols-2 gap-2">
            <label className="space-y-0.5 text-[10px] font-semibold text-[#6B7280]">
              <span>Background</span>
              <input
                type="color"
                value={cfg.bgColor || '#0F172A'}
                onChange={(e) => update({ bgColor: e.target.value })}
                className="w-full h-7 rounded border border-[#E2E6EC] cursor-pointer"
              />
            </label>
            <label className="space-y-0.5 text-[10px] font-semibold text-[#6B7280]">
              <span>Text Color</span>
              <input
                type="color"
                value={cfg.textColor || '#FFFFFF'}
                onChange={(e) => update({ textColor: e.target.value })}
                className="w-full h-7 rounded border border-[#E2E6EC] cursor-pointer"
              />
            </label>
          </div>

          <div className="space-y-1.5 pt-1 border-t border-[#EEF0F4]">
            <div className="flex items-center justify-between gap-1">
              <button
                type="button"
                onClick={() => handlePickImage('background')}
                className="flex-1 h-7 px-2 rounded-[6px] border border-[#E2E6EC] bg-white hover:bg-[#F3F5F8] text-[10.5px] font-medium inline-flex items-center justify-center gap-1 cursor-pointer"
              >
                <ImageIcon className="w-3 h-3" /> {cfg.bgImagePath ? 'Change Photo' : 'Add Photo'}
              </button>
              {cfg.bgImagePath && (
                <button
                  type="button"
                  onClick={() => update({ bgImagePath: undefined })}
                  className="h-7 px-2 rounded-[6px] border border-[#E2E6EC] text-red-600 hover:bg-red-50 cursor-pointer"
                  title="Clear background photo"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              )}
            </div>

            <div className="flex items-center justify-between gap-1">
              <button
                type="button"
                onClick={() => handlePickImage('logo')}
                className="flex-1 h-7 px-2 rounded-[6px] border border-[#E2E6EC] bg-white hover:bg-[#F3F5F8] text-[10.5px] font-medium inline-flex items-center justify-center gap-1 cursor-pointer"
              >
                <ImageIcon className="w-3 h-3" /> {cfg.logoPath ? 'Change Logo' : 'Add Logo'}
              </button>
              {cfg.logoPath && (
                <button
                  type="button"
                  onClick={() => update({ logoPath: undefined })}
                  className="h-7 px-2 rounded-[6px] border border-[#E2E6EC] text-red-600 hover:bg-red-50 cursor-pointer"
                  title="Clear logo"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              )}
            </div>
          </div>

          <p className="text-[10px] text-[#6B7280] leading-relaxed">
            Captions end at the last clip. Background music continues under the end screen and fades out cleanly (no loop).
          </p>
        </>
      )}

      <div className="flex items-center gap-1.5 pt-2 border-t border-[#EEF0F4]">
        <button
          type="button"
          onClick={handleSaveDefault}
          className="flex-1 h-7 px-2 rounded-[6px] bg-[#EAF1FD] hover:bg-[#DCE8FC] text-[#1D5FE0] text-[10.5px] font-semibold inline-flex items-center justify-center gap-1 cursor-pointer"
        >
          <Save className="w-3 h-3" /> Save Default
        </button>
        <button
          type="button"
          onClick={handleLoadDefault}
          className="h-7 px-2 rounded-[6px] border border-[#E2E6EC] bg-white hover:bg-[#F3F5F8] text-[#374151] text-[10.5px] font-medium inline-flex items-center gap-1 cursor-pointer"
        >
          <RotateCcw className="w-3 h-3" /> Use Default
        </button>
      </div>
    </div>
  );
};

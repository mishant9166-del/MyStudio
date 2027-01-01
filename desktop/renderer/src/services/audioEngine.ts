// Cross-Platform Web Audio Engine for MyStudio
// Provides full real-time mixing, monitoring, playlist playback, and master stream recording

interface InputChannel {
  sourceId: string;
  deviceId: string;
  stream: MediaStream;
  sourceNode: MediaStreamAudioSourceNode;
  highpassFilter?: BiquadFilterNode;
  gateGainNode?: GainNode;
  delayNode?: DelayNode;
  inputGain: GainNode;
  monitorGain: GainNode;
  analyser: AnalyserNode;
  volumeDb: number;
  muted: boolean;
  noiseSuppression?: boolean;
  noiseSuppressionLevel?: number;
  lastVoiceTime?: number;
}

class AudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private masterDestination: MediaStreamAudioDestinationNode | null = null;

  // Direct zero-latency hardware loopback (routes directly to ctx.destination soundcard DAC)
  private monitorMasterGain: GainNode | null = null;
  private isMonitoringEnabled = false;
  private currentMonitorDeviceId: string | null = null;

  private playlistAudioElement: HTMLAudioElement | null = null;
  private playlistSourceNode: MediaElementAudioSourceNode | null = null;
  private playlistGain: GainNode | null = null;
  private onTrackEndedCallback: (() => void) | null = null;
  private onDeviceDisconnectedCallback: ((sourceId: string) => void) | null = null;
  private hasFiredEnded = false;
  private isTransitioningTrack = false;

  private inputs = new Map<string, InputChannel>();
  private sourceGenerations = new Map<string, number>();
  private globalSoundEnabled = true;
  private noiseGateAnimId: number | null = null;

  private getAudioContext(): AudioContext {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      this.ctx = new AudioCtx({
        latencyHint: 'interactive',
        sampleRate: 48000
      });
      this.initGraph();
      if (this.currentMonitorDeviceId) {
        this.setPlaybackDevice(this.currentMonitorDeviceId).catch(() => {});
      }
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private initGraph() {
    if (!this.ctx) return;

    // 1. Master Output (Mixed stream for recording and broadcasting)
    this.masterGain = this.ctx.createGain();
    this.masterGain.gain.value = this.globalSoundEnabled ? 1 : 0;
    this.masterDestination = this.ctx.createMediaStreamDestination();
    this.masterGain.connect(this.masterDestination);

    // 2. Monitoring (Direct zero-latency hardware loopback to headphones/speakers)
    this.monitorMasterGain = this.ctx.createGain();
    this.monitorMasterGain.gain.value = this.isMonitoringEnabled ? 1 : 0;
    this.monitorMasterGain.connect(this.ctx.destination);

    // 3. Audio Playlist Player
    this.playlistAudioElement = new Audio();
    this.playlistAudioElement.preload = 'auto';
    this.playlistSourceNode = this.ctx.createMediaElementSource(this.playlistAudioElement);
    this.playlistGain = this.ctx.createGain();
    this.playlistGain.gain.value = 0.4; // 40% default volume

    // Route playlist to master (stream/recording) and to local destination (headphones)
    this.playlistSourceNode.connect(this.playlistGain);
    this.playlistGain.connect(this.masterGain);
    this.playlistGain.connect(this.ctx.destination);

    const triggerTrackEnded = () => {
      if (this.hasFiredEnded || this.isTransitioningTrack) return;
      this.hasFiredEnded = true;
      if (this.onTrackEndedCallback) {
        this.onTrackEndedCallback();
      }
    };

    this.playlistAudioElement.addEventListener('ended', () => {
      triggerTrackEnded();
    });

    // Timeupdate fallback: if track reaches the end (within 200ms of duration) and playing
    this.playlistAudioElement.addEventListener('timeupdate', () => {
      if (this.playlistAudioElement && !this.playlistAudioElement.paused && !this.hasFiredEnded && !this.isTransitioningTrack) {
        const cur = this.playlistAudioElement.currentTime;
        const dur = this.playlistAudioElement.duration;
        if (dur > 0 && cur >= dur - 0.2) {
          triggerTrackEnded();
        }
      }
    });
  }

  public getMasterStream(): MediaStream | null {
    this.getAudioContext();
    return this.masterDestination ? this.masterDestination.stream : null;
  }

  // --- Global Sound ---
  public setGlobalSound(enabled: boolean) {
    this.globalSoundEnabled = enabled;
    const ctx = this.getAudioContext();
    if (this.masterGain) {
      this.masterGain.gain.setValueAtTime(enabled ? 1 : 0, ctx.currentTime);
    }
  }

  public onDeviceDisconnected(callback: (sourceId: string) => void) {
    this.onDeviceDisconnectedCallback = callback;
  }

  // --- Inputs / Microphones ---
  public async addInput(
    sourceId: string,
    deviceId: string,
    volumeDb = 0,
    muted = false,
    syncOffsetMs = 0,
    noiseSuppression = false,
    noiseSuppressionLevel = 50
  ): Promise<boolean> {
    const ctx = this.getAudioContext();

    // Generation tracking prevents race conditions (e.g. React StrictMode or rapid re-renders) from orphaning duplicate audio nodes
    const gen = (this.sourceGenerations.get(sourceId) || 0) + 1;
    this.sourceGenerations.set(sourceId, gen);

    // Clean up any existing channel with this sourceId OR same physical deviceId
    this.removeInput(sourceId);
    if (deviceId && deviceId !== 'default') {
      for (const [existingId, ch] of this.inputs.entries()) {
        if (ch.deviceId === deviceId) {
          this.removeInput(existingId);
        }
      }
    }

    try {
      const targetDeviceId = (deviceId && deviceId !== 'default') ? { exact: deviceId } : undefined;

      const audioConstraints: any = {
        deviceId: targetDeviceId,
        echoCancellation: false,
        autoGainControl: false,
        noiseSuppression: false,
        latency: 0,
        channelCount: { ideal: 2 },
        sampleRate: { ideal: 48000 }
      };

      // Disable default WebRTC APM echoCancellation and latency buffering to achieve true zero-latency audio capture (~3ms)
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: audioConstraints,
        video: false
      });

      // If a newer addInput request for this source was made while awaiting getUserMedia, abort immediately to prevent duplicate streams
      if (this.sourceGenerations.get(sourceId) !== gen) {
        stream.getTracks().forEach(t => t.stop());
        return false;
      }

      // Ensure any previous input for this source is cleaned up before attaching new nodes
      if (this.inputs.has(sourceId)) {
        this.removeInput(sourceId);
      }

      // Listen for physical track ending (unplugged, Bluetooth disconnected, device removed)
      const audioTrack = stream.getAudioTracks()[0];
      if (audioTrack) {
        audioTrack.onended = () => {
          console.warn(`[audioEngine] Audio track ended for source ${sourceId} (${deviceId})`);
          this.removeInput(sourceId);
          if (this.onDeviceDisconnectedCallback) {
            this.onDeviceDisconnectedCallback(sourceId);
          }
        };
      }

      const sourceNode = ctx.createMediaStreamSource(stream);
      const delayNode = ctx.createDelay(10.0); // Up to 10000ms (10s) sync offset matching ManyCam
      const initialDelaySec = Math.max(0, Math.min(10.0, (syncOffsetMs || 0) / 1000));
      delayNode.delayTime.setValueAtTime(initialDelaySec, ctx.currentTime);

      // Low-end rumble filter (cuts sub-80Hz AC hum and desk vibrations)
      const highpassFilter = ctx.createBiquadFilter();
      highpassFilter.type = 'highpass';
      highpassFilter.frequency.setValueAtTime(80, ctx.currentTime);

      // Downward noise gate gain node (cuts outer background noise when not speaking, keeps voice 100% natural and clear)
      const gateGainNode = ctx.createGain();
      gateGainNode.gain.setValueAtTime(1.0, ctx.currentTime);

      const inputGain = ctx.createGain();
      const gainVal = muted ? 0 : Math.pow(10, volumeDb / 20);
      inputGain.gain.setValueAtTime(gainVal, ctx.currentTime);

      const monitorGain = ctx.createGain();
      monitorGain.gain.setValueAtTime(this.isMonitoringEnabled && !muted ? gainVal : 0, ctx.currentTime);

      const analyser = ctx.createAnalyser();
      analyser.fftSize = 512;
      analyser.smoothingTimeConstant = 0.2;

      // Connect: source -> highpassFilter -> gateGainNode -> delayNode -> inputGain -> masterGain
      sourceNode.connect(highpassFilter);
      highpassFilter.connect(gateGainNode);
      gateGainNode.connect(delayNode);
      delayNode.connect(inputGain);
      inputGain.connect(this.masterGain!);

      // Connect: delayNode -> monitorGain -> monitorMasterGain (direct low-latency hardware output)
      delayNode.connect(monitorGain);
      if (this.monitorMasterGain) {
        monitorGain.connect(this.monitorMasterGain);
      }

      // Connect to analyser for meters and gate detection (post-source)
      sourceNode.connect(analyser);

      this.inputs.set(sourceId, {
        sourceId,
        deviceId,
        stream,
        sourceNode,
        highpassFilter,
        gateGainNode,
        delayNode,
        inputGain,
        monitorGain,
        analyser,
        volumeDb,
        muted,
        noiseSuppression,
        noiseSuppressionLevel
      });

      if (noiseSuppression) {
        this.setSourceNoiseSuppression(sourceId, true);
      }

      return true;
    } catch (err) {
      console.warn(`[audioEngine] Failed to add audio input for source ${sourceId} (${deviceId}):`, err);
      if (this.onDeviceDisconnectedCallback) {
        this.onDeviceDisconnectedCallback(sourceId);
      }
      return false;
    }
  }

  public getInputLevel(sourceId: string): number {
    const channel = this.inputs.get(sourceId);
    if (!channel || channel.muted) return 0;
    const dataArray = new Uint8Array(channel.analyser.frequencyBinCount);
    channel.analyser.getByteFrequencyData(dataArray);
    let sum = 0;
    for (let i = 0; i < dataArray.length; i++) {
      sum += dataArray[i];
    }
    const avg = sum / dataArray.length;
    // Map avg to 0..100% with visual boost
    return Math.min(100, Math.round((avg / 40) * 100));
  }

  public setSyncOffset(sourceId: string, offsetMs: number) {
    const channel = this.inputs.get(sourceId);
    if (channel && channel.delayNode && this.ctx) {
      // 0 to 10000ms (0 to 10s, matching ManyCam)
      const delaySec = Math.max(0, Math.min(10.0, (offsetMs || 0) / 1000));
      channel.delayNode.delayTime.cancelScheduledValues(this.ctx.currentTime);
      channel.delayNode.delayTime.setValueAtTime(delaySec, this.ctx.currentTime);
    }
  }

  public async setSourceNoiseSuppression(sourceId: string, enabled: boolean) {
    const channel = this.inputs.get(sourceId);
    if (!channel) return;
    channel.noiseSuppression = enabled;

    // Apply native WebRTC stationary noise suppression without echoCancellation to prevent voice blur
    const audioTrack = channel.stream.getAudioTracks()[0];
    if (audioTrack && typeof audioTrack.applyConstraints === 'function') {
      try {
        await audioTrack.applyConstraints({
          noiseSuppression: enabled,
          echoCancellation: false, // Critical: never enable echoCancellation for mic inputs (prevents voice blur and 200ms lag)
          autoGainControl: false
        });
      } catch (err) {
        console.warn('[audioEngine] Could not apply track noiseSuppression constraints:', err);
      }
    }

    // Control real downward noise gate for removing outer noise
    if (enabled) {
      this.startNoiseGateLoop();
    } else if (channel.gateGainNode && this.ctx) {
      channel.gateGainNode.gain.cancelScheduledValues(this.ctx.currentTime);
      channel.gateGainNode.gain.setValueAtTime(1.0, this.ctx.currentTime);
    }
  }

  public setSourceNoiseSuppressionLevel(sourceId: string, level: number) {
    const channel = this.inputs.get(sourceId);
    if (!channel) return;
    channel.noiseSuppressionLevel = level;
  }

  private startNoiseGateLoop() {
    if (this.noiseGateAnimId) return;

    const tick = () => {
      let hasActiveGate = false;
      const now = this.ctx?.currentTime || 0;
      const nowMs = performance.now();

      this.inputs.forEach(ch => {
        if (!ch.noiseSuppression || ch.muted || !ch.gateGainNode || !this.ctx) {
          if (ch.gateGainNode && this.ctx && !ch.noiseSuppression) {
            ch.gateGainNode.gain.setValueAtTime(1.0, now);
          }
          return;
        }

        hasActiveGate = true;
        const floatBuffer = new Float32Array(ch.analyser.fftSize);
        ch.analyser.getFloatTimeDomainData(floatBuffer);

        let sumSquares = 0;
        for (let i = 0; i < floatBuffer.length; i++) {
          const sample = floatBuffer[i];
          sumSquares += sample * sample;
        }
        const rms = Math.sqrt(sumSquares / floatBuffer.length);
        const db = 20 * Math.log10(Math.max(rms, 0.0001)); // Range: -80 dB to 0 dB

        // Level (1 to 100, default 50) maps threshold between -48 dB and -26 dB
        const level = ch.noiseSuppressionLevel ?? 50;
        const thresholdDb = -48 + (Math.max(1, Math.min(100, level)) / 100) * 22;

        if (db > thresholdDb) {
          ch.lastVoiceTime = nowMs;
          // Voice detected: open gate fast (4ms) so speech is 100% natural, crisp, uncompressed
          ch.gateGainNode.gain.setTargetAtTime(1.0, now, 0.004);
        } else {
          const elapsed = nowMs - (ch.lastVoiceTime || 0);
          if (elapsed > 120) {
            // Silence / outer room noise: smoothly mute outer noise without clipping
            ch.gateGainNode.gain.setTargetAtTime(0.0, now, 0.04);
          }
        }
      });

      if (hasActiveGate) {
        this.noiseGateAnimId = requestAnimationFrame(tick);
      } else {
        this.noiseGateAnimId = null;
      }
    };

    this.noiseGateAnimId = requestAnimationFrame(tick);
  }

  public removeInput(sourceId: string) {
    const channel = this.inputs.get(sourceId);
    if (!channel) return;

    try {
      channel.stream.getTracks().forEach(t => t.stop());
      channel.sourceNode.disconnect();
      channel.highpassFilter?.disconnect();
      channel.gateGainNode?.disconnect();
      channel.delayNode?.disconnect();
      channel.inputGain.disconnect();
      channel.monitorGain.disconnect();
      channel.analyser.disconnect();
    } catch (e) {
      console.error('Error disconnecting audio channel:', e);
    }
    this.inputs.delete(sourceId);
  }

  public setInputVolume(sourceId: string, volumeDb: number) {
    const channel = this.inputs.get(sourceId);
    if (!channel || !this.ctx) return;
    channel.volumeDb = volumeDb;
    const gainVal = channel.muted ? 0 : Math.pow(10, volumeDb / 20);
    channel.inputGain.gain.setValueAtTime(gainVal, this.ctx.currentTime);
    channel.monitorGain.gain.setValueAtTime(this.isMonitoringEnabled && !channel.muted ? gainVal : 0, this.ctx.currentTime);
  }

  public setInputMute(sourceId: string, muted: boolean) {
    const channel = this.inputs.get(sourceId);
    if (!channel || !this.ctx) return;
    channel.muted = muted;
    const gainVal = muted ? 0 : Math.pow(10, channel.volumeDb / 20);
    channel.inputGain.gain.setValueAtTime(gainVal, this.ctx.currentTime);
    channel.monitorGain.gain.setValueAtTime(this.isMonitoringEnabled && !muted ? gainVal : 0, this.ctx.currentTime);
  }

  // --- Monitoring & Playback Device Routing ---
  public setAudioMonitoring(enabled: boolean) {
    this.isMonitoringEnabled = enabled;
    const ctx = this.getAudioContext();
    if (ctx && ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }

    if (this.monitorMasterGain) {
      this.monitorMasterGain.gain.setValueAtTime(enabled ? 1 : 0, ctx.currentTime);
    }

    this.inputs.forEach(channel => {
      const gainVal = enabled && !channel.muted ? Math.pow(10, channel.volumeDb / 20) : 0;
      channel.monitorGain.gain.setValueAtTime(gainVal, ctx.currentTime);
    });
  }

  public async setPlaybackDevice(deviceId: string) {
    this.currentMonitorDeviceId = deviceId;
    const ctx = this.getAudioContext();
    if (ctx && ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }

    // W3C spec: empty string '' routes to system default audio output on both Windows and macOS
    const targetSinkId = (!deviceId || deviceId === 'default') ? '' : deviceId;

    if (this.ctx && typeof (this.ctx as any).setSinkId === 'function') {
      try {
        await (this.ctx as any).setSinkId(targetSinkId);
        console.log(`[audioEngine] AudioContext sinkId set to: "${targetSinkId}"`);
      } catch (err) {
        console.warn('[audioEngine] Could not set sinkId on audio context:', err);
      }
    }

    if (this.playlistAudioElement && typeof (this.playlistAudioElement as any).setSinkId === 'function') {
      try {
        await (this.playlistAudioElement as any).setSinkId(targetSinkId);
      } catch (err) {
        console.warn('[audioEngine] Could not set sinkId on playlist audio element:', err);
      }
    }
  }

  // --- Playlist Playback ---
  public async playTrack(url: string) {
    this.getAudioContext();
    if (!this.playlistAudioElement) return;

    this.isTransitioningTrack = true;
    this.hasFiredEnded = false;

    try {
      this.playlistAudioElement.pause();
      this.playlistAudioElement.src = url;
      this.playlistAudioElement.currentTime = 0;
      this.playlistAudioElement.load();

      if (this.ctx && this.ctx.state === 'suspended') {
        await this.ctx.resume().catch(() => {});
      }

      const playPromise = this.playlistAudioElement.play();
      if (playPromise !== undefined) {
        await playPromise;
      }
    } catch (err: any) {
      if (err?.name !== 'AbortError') {
        console.warn('[audioEngine] playTrack error:', err);
      }
    } finally {
      this.isTransitioningTrack = false;
    }
  }

  public pauseTrack() {
    if (this.playlistAudioElement) {
      this.playlistAudioElement.pause();
    }
  }

  public stopPlaylist() {
    if (this.playlistAudioElement) {
      this.playlistAudioElement.pause();
      this.playlistAudioElement.src = '';
      this.playlistAudioElement.currentTime = 0;
      this.hasFiredEnded = false;
      this.isTransitioningTrack = false;
    }
  }

  public resumeTrack() {
    this.getAudioContext();
    if (this.playlistAudioElement && this.playlistAudioElement.src) {
      this.playlistAudioElement.play().catch(console.error);
    }
  }

  public setPlaylistVolume(percent: number) {
    const ctx = this.getAudioContext();
    if (this.playlistGain) {
      this.playlistGain.gain.setValueAtTime(Math.max(0, Math.min(1, percent / 100)), ctx.currentTime);
    }
  }

  public getPlaylistCurrentTime(): number {
    return (this.playlistAudioElement && this.playlistAudioElement.src) ? (this.playlistAudioElement.currentTime || 0) : 0;
  }

  public getPlaylistDuration(): number {
    const d = (this.playlistAudioElement && this.playlistAudioElement.src) ? this.playlistAudioElement.duration : 0;
    return (d && !isNaN(d) && isFinite(d)) ? d : 0;
  }

  public seekPlaylist(seconds: number) {
    if (this.playlistAudioElement && Number.isFinite(seconds)) {
      this.playlistAudioElement.currentTime = Math.max(0, seconds);
      this.hasFiredEnded = false;
    }
  }

  public onPlaylistTimeUpdate(callback: (currentTime: number, duration: number) => void): () => void {
    if (!this.playlistAudioElement) return () => {};
    const handler = () => {
      callback(this.getPlaylistCurrentTime(), this.getPlaylistDuration());
    };
    this.playlistAudioElement.addEventListener('timeupdate', handler);
    this.playlistAudioElement.addEventListener('loadedmetadata', handler);
    this.playlistAudioElement.addEventListener('durationchange', handler);
    return () => {
      this.playlistAudioElement?.removeEventListener('timeupdate', handler);
      this.playlistAudioElement?.removeEventListener('loadedmetadata', handler);
      this.playlistAudioElement?.removeEventListener('durationchange', handler);
    };
  }

  public onTrackEnded(callback: () => void) {
    this.onTrackEndedCallback = callback;
  }

  // External per-source audio channels (Video elements, YouTube/Web WebFrameMain, optional Desktop loopback)
  private externalChannels = new Map<
    string,
    {
      node: AudioNode;
      gain: GainNode;
      stream?: MediaStream;
      volumeDb: number;
      muted: boolean;
      monitorConnected?: boolean;
      label: string;
    }
  >();
  private externalChangeListeners = new Set<() => void>();

  private notifyExternalChanged(): void {
    this.externalChangeListeners.forEach((cb) => {
      try { cb(); } catch {}
    });
  }

  public onExternalInputsChange(cb: () => void): () => void {
    this.externalChangeListeners.add(cb);
    return () => this.externalChangeListeners.delete(cb);
  }

  public listExternalInputs(): Array<{ sourceId: string; label: string; volumeDb: number; muted: boolean }> {
    return Array.from(this.externalChannels.entries()).map(([sourceId, ch]) => ({
      sourceId,
      label: ch.label,
      volumeDb: ch.volumeDb,
      muted: ch.muted,
    }));
  }

  private dbToLinear(db: number): number {
    if (db <= -60) return 0;
    return Math.pow(10, db / 20);
  }

  public addExternalStreamInput(
    sourceId: string,
    stream: MediaStream,
    volumeDb = 0,
    muted = false,
    options?: { monitor?: boolean; label?: string }
  ): boolean {
    const audioTracks = stream.getAudioTracks();
    if (audioTracks.length === 0) return false;
    this.removeExternalInput(sourceId);
    const ctx = this.getAudioContext();
    if (!this.masterGain) return false;

    const node = ctx.createMediaStreamSource(stream);
    const gain = ctx.createGain();
    gain.gain.value = muted ? 0 : this.dbToLinear(volumeDb);
    node.connect(gain);
    // Connect to masterGain (recording/stream mix) EXACTLY ONCE
    gain.connect(this.masterGain);
    // When enableLocalEcho is false, optionally monitor directly to speakers/headphones
    // WITHOUT feeding back into masterGain (so user hears it live, recorded once).
    if (options?.monitor) {
      gain.connect(ctx.destination);
    }
    this.externalChannels.set(sourceId, {
      node,
      gain,
      stream,
      volumeDb,
      muted,
      label: options?.label || sourceId,
    });
    this.notifyExternalChanged();
    return true;
  }

  public addMediaElementInput(
    sourceId: string,
    element: HTMLMediaElement,
    volumeDb = 0,
    muted = false,
    label?: string,
    monitor = false
  ): boolean {
    if (this.externalChannels.has(sourceId)) return true;
    const ctx = this.getAudioContext();
    if (!this.masterGain) return false;
    try {
      const node = ctx.createMediaElementSource(element);
      const gain = ctx.createGain();
      gain.gain.value = muted ? 0 : this.dbToLinear(volumeDb);
      node.connect(gain);
      gain.connect(this.masterGain);
      if (monitor) {
        gain.connect(ctx.destination);
      }
      this.externalChannels.set(sourceId, {
        node,
        gain,
        volumeDb,
        muted,
        monitorConnected: monitor,
        label: label || sourceId,
      });
      this.notifyExternalChanged();
      return true;
    } catch {
      return false;
    }
  }

  public setExternalInputMonitor(sourceId: string, monitor: boolean): void {
    const ch = this.externalChannels.get(sourceId);
    const ctx = this.ctx;
    if (!ch || !ctx) return;
    if (monitor && !ch.monitorConnected) {
      try {
        ch.gain.connect(ctx.destination);
        ch.monitorConnected = true;
      } catch {}
    } else if (!monitor && ch.monitorConnected) {
      try {
        ch.gain.disconnect(ctx.destination);
        ch.monitorConnected = false;
      } catch {}
    }
  }

  public setExternalInputVolume(sourceId: string, volumeDb: number): void {
    const ch = this.externalChannels.get(sourceId);
    if (!ch) return;
    ch.volumeDb = volumeDb;
    ch.gain.gain.value = ch.muted ? 0 : this.dbToLinear(volumeDb);
    this.notifyExternalChanged();
  }

  public setExternalInputMute(sourceId: string, muted: boolean): void {
    const ch = this.externalChannels.get(sourceId);
    if (!ch) return;
    ch.muted = muted;
    ch.gain.gain.value = muted ? 0 : this.dbToLinear(ch.volumeDb);
    this.notifyExternalChanged();
  }

  public removeExternalInput(sourceId: string): void {
    const ch = this.externalChannels.get(sourceId);
    if (!ch) return;
    try { ch.node.disconnect(); } catch {}
    try { ch.gain.disconnect(); } catch {}
    if (ch.stream) {
      ch.stream.getTracks().forEach((t) => t.stop());
    }
    this.externalChannels.delete(sourceId);
    this.notifyExternalChanged();
  }

  public destroy() {
    this.inputs.forEach((_, id) => this.removeInput(id));
    Array.from(this.externalChannels.keys()).forEach((id) => this.removeExternalInput(id));
    if (this.ctx) {
      try {
        this.ctx.close();
      } catch {}
      this.ctx = null;
    }
  }
}

// Preserve single active audio engine instance across Vite Hot Module Reloads
if (typeof window !== 'undefined' && (window as any).__MYSTUDIO_AUDIO_ENGINE__) {
  try {
    (window as any).__MYSTUDIO_AUDIO_ENGINE__.destroy();
  } catch {}
}

export const audioEngine = new AudioEngine();

if (typeof window !== 'undefined') {
  (window as any).__MYSTUDIO_AUDIO_ENGINE__ = audioEngine;
}


import { useEffect, useState } from 'react';
import {
  Bot,
  Briefcase,
  Camera,
  Captions,
  CheckCircle2,
  Film,
  Layers,
  MonitorPlay,
  Radio,
  Send,
  Sliders,
  Sparkles,
  UserCheck,
  Wand2,
} from 'lucide-react';

const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:3001';
const BUSINESS_PORTAL_URL = import.meta.env.VITE_BUSINESS_URL || 'http://localhost:5173';

const FEATURES = [
  {
    id: 'live-studio',
    title: 'Live Studio & Presets',
    subtitle: 'Switch complete scenes in one click',
    icon: MonitorPlay,
    screenshot: '/screenshots/live-studio.png',
    screenshotLabel: 'Live Studio Canvas + 5 Instant Scene Presets',
    summary:
      'Build up to 5 reusable studio presets combining your camera, screen share, PDFs, slides, images, and text overlays—without interrupting your live feed.',
    steps: [
      'Open MyStudio and pick Preset 1–5 from the bottom preset bar.',
      'Click + Add Source in the left panel to add your Camera, Screen, PDF, PPT, or Media.',
      'Drag, resize, or crop any layer directly on the live preview canvas.',
      'Click between presets anytime during class or broadcast for instant transitions.',
    ],
    tip: 'Pro Tip: Keep Preset 1 for Full Camera, Preset 2 for Slides + Picture-in-Picture, and Preset 3 for Fullscreen Whiteboard.',
    mockupTitle: 'Scene Canvas & Presets',
    mockupItems: ['Preset 1: Intro Camera', 'Preset 2: Slides + PiP', 'Preset 3: Full Screen Demo'],
  },
  {
    id: 'virtual-bg',
    title: 'Virtual Background & Chroma Key',
    subtitle: 'Blur, Replace, or Green Screen with Brush',
    icon: Wand2,
    screenshot: '/screenshots/virtual-background.png',
    screenshotLabel: 'Virtual Background (Blur / Replace / Chroma Key + Brush)',
    summary:
      'Powered by real-time person segmentation and WebGL processing. Blur your room smoothly, swap in 20+ built-in backdrops, or key out wrinkled green screens with the Correction Brush.',
    steps: [
      'Select your camera layer and open the Background (Effects) tab in the left sidebar.',
      'Turn ON Virtual Background and choose Blur, Replace, or Chroma Key.',
      'For Replace, pick from 20+ built-in backdrops or upload and save your own custom backdrop.',
      'For Chroma Key, pick your cloth color (or Auto), fine-tune Similarity/Smoothness/Spill, and use Erase/Keep brush strokes for tricky corners.',
    ],
    tip: 'Pro Tip: Your Erase brush stays person-safe by default so it will not cut into your face or hands when you move.',
    mockupTitle: 'Background Controls',
    mockupItems: ['Blur Amount: 0–100%', '20+ Built-In Backdrops', 'Chroma Key + Correction Brush'],
  },
  {
    id: 'auto-framing',
    title: 'AI Auto-Framing',
    subtitle: 'Stay centered automatically as you teach',
    icon: UserCheck,
    screenshot: '/screenshots/auto-framing.png',
    screenshotLabel: 'Auto-Framing Tracking Face & Upper Body',
    summary:
      'Automatically crops and pans your camera feed to keep you centered in frame while ignoring tiny jittery movements—perfect for teachers standing near a board.',
    steps: [
      'Open the Background & Framing panel while your camera source is selected.',
      'Toggle Auto-Framing ON.',
      'Move naturally—MyStudio smoothly tracks your position without sudden jumps.',
      'Toggle OFF anytime to return to your full wide camera angle.',
    ],
    tip: 'Pro Tip: Combine Auto-Framing with Virtual Background Replace for a clean studio look from any room.',
    mockupTitle: 'Auto-Framing Status',
    mockupItems: ['Smooth Damped Tracking', 'Ignores Micro-Jitter', 'Works on Windows & macOS'],
  },
  {
    id: 'ai-copilot',
    title: 'AI Copilot',
    subtitle: 'Control the entire studio by typing',
    icon: Bot,
    screenshot: '/screenshots/ai-copilot.png',
    screenshotLabel: 'AI Assistant Controlling Studio Sources & Presets',
    summary:
      'Ask the built-in AI assistant to load files into presets, toggle backgrounds, switch scenes, or help troubleshoot studio settings using natural language.',
    steps: [
      'Click the AI icon in the right-hand studio dock to open the assistant.',
      'Type a command such as "Add my lecture PDF to Preset 5" or "Turn on background blur".',
      'Watch AI execute the studio action directly and confirm what changed.',
      'Use the up/down jump arrows to navigate long conversations quickly.',
    ],
    tip: 'Pro Tip: You can drag the AI panel edge all the way down to 0 width to hide it, and drag it back open anytime.',
    mockupTitle: 'AI Command Examples',
    mockupItems: ['"Add PDF to Preset 5"', '"Switch to Preset 2"', '"Enable Background Blur"'],
  },
  {
    id: 'captions-teleprompter',
    title: 'Live Captions & Teleprompter',
    subtitle: 'Speak clearly and reach every student',
    icon: Captions,
    screenshot: '/screenshots/captions-teleprompter.png',
    screenshotLabel: 'Live Subtitles & Floating Teleprompter Script',
    summary:
      'Display real-time captions on stream for accessibility and keep your talking points scrolling smoothly right next to your camera lens.',
    steps: [
      'Open the Captions or Teleprompter tab from the studio toolbar.',
      'Paste or load your script into the Teleprompter and set scroll speed & font size.',
      'Enable Live Captions to transcribe your microphone directly onto your output canvas.',
    ],
    tip: 'Pro Tip: Position the Teleprompter near the top center of your screen so your eyes stay aligned with the webcam.',
    mockupTitle: 'Accessibility & Script',
    mockupItems: ['Real-Time Speech Captions', 'Adjustable Scroll Speed', 'Custom Font & Contrast'],
  },
  {
    id: 'record-stream',
    title: 'Recording, Streaming & Virtual Cam',
    subtitle: 'Same processed output everywhere',
    icon: Radio,
    screenshot: '/screenshots/record-stream.png',
    screenshotLabel: 'Multi-Destination Streaming & Local Recording',
    summary:
      'Record locally in high quality, broadcast to YouTube, Twitch, or Facebook, or send your processed MyStudio scene to Zoom, Teams, or Meet via Virtual Camera.',
    steps: [
      'Connect your streaming account or enter an RTMP stream key in Studio Settings.',
      'Click Record to save a local copy or Go Live to start broadcasting.',
      'Select MyStudio Virtual Camera inside Zoom, Google Meet, or OBS to share your studio output.',
    ],
    tip: 'Pro Tip: Your original source recordings are never overwritten—edits are stored safely in project files.',
    mockupTitle: 'Output Targets',
    mockupItems: ['Local MP4/MKV Recording', 'YouTube / Twitch / Facebook', 'Virtual Camera Output'],
  },
  {
    id: 'video-editor',
    title: 'Built-In Video Editor',
    subtitle: 'Trim, arrange, and export without leaving MyStudio',
    icon: Film,
    screenshot: '/screenshots/video-editor.png',
    screenshotLabel: 'Non-Destructive Timeline Video Editor',
    summary:
      'Jump straight from recording into the built-in timeline editor. Trim mistakes, split clips, adjust audio, and export polished lessons using non-destructive project files.',
    steps: [
      'Switch to the Video Editor view after finishing a recording (or import a clip).',
      'Scrub the timeline, split segments, and remove pauses or mistakes.',
      'Save your edits in a non-destructive project file so your raw recording stays untouched.',
      'Export your final video with background progress tracking and cancel support.',
    ],
    tip: 'Pro Tip: Every edit is saved in the project file, meaning you can always revert to your original source video.',
    mockupTitle: 'Timeline Workflow',
    mockupItems: ['Non-Destructive Project Files', 'Frame-Accurate Splitting', 'Background Export Progress'],
  },
];

function ScreenshotPreview({ feature }) {
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [feature.id]);

  return (
    <div className="screenshot-box">
      {!imgFailed ? (
        <img
          src={feature.screenshot}
          alt={feature.screenshotLabel}
          onError={() => setImgFailed(true)}
        />
      ) : (
        <div className="screenshot-fallback">
          <div>
            <div className="pill" style={{ marginBottom: 10 }}>
              <Camera size={14} /> Feature Preview Slot
            </div>
            <h4 style={{ fontSize: '1.1rem', marginBottom: 8 }}>{feature.screenshotLabel}</h4>
            <p style={{ color: '#94a3b8', fontSize: '0.88rem' }}>
              Drop an actual screenshot image at{' '}
              <code style={{ color: '#93c5fd' }}>website/public{feature.screenshot}</code> to display
              your live app capture here automatically.
            </p>
          </div>
          <div className="preview-pane">
            <h4>
              <Sliders size={14} /> {feature.mockupTitle}
            </h4>
            {feature.mockupItems.map((item) => (
              <div key={item} className="mini-item">
                <span>{item}</span>
                <CheckCircle2 size={14} color="#10b981" />
              </div>
            ))}
          </div>
        </div>
      )}
      <div className="screenshot-caption">
        <span>{feature.screenshotLabel}</span>
        <span>Image path: website/public{feature.screenshot}</span>
      </div>
    </div>
  );
}

export default function App() {
  const [activeFeatureId, setActiveFeatureId] = useState(FEATURES[0].id);
  const [plans, setPlans] = useState([]);
  const [plansError, setPlansError] = useState('');
  const [contactEmail, setContactEmail] = useState('support@mystudio.com');

  const [form, setForm] = useState({ name: '', email: '', message: '' });
  const [sending, setSending] = useState(false);
  const [formFeedback, setFormFeedback] = useState({ type: '', text: '' });

  const activeFeature = FEATURES.find((f) => f.id === activeFeatureId) || FEATURES[0];

  useEffect(() => {
    let cancelled = false;

    async function loadPublicInfo() {
      try {
        const [plansRes, contactRes] = await Promise.all([
          fetch(`${API_URL}/api/plans`),
          fetch(`${API_URL}/api/contact-settings`),
        ]);

        if (!plansRes.ok) {
          throw new Error(`Could not load plans (${plansRes.status})`);
        }
        const plansData = await plansRes.json();
        if (!cancelled && Array.isArray(plansData)) {
          setPlans(plansData);
        }

        if (contactRes.ok) {
          const contactData = await contactRes.json();
          if (!cancelled && contactData?.email) {
            setContactEmail(contactData.email);
          }
        }
      } catch (err) {
        if (!cancelled) {
          setPlansError(err.message || 'Unable to load plans from backend.');
        }
      }
    }

    loadPublicInfo();
    return () => {
      cancelled = true;
    };
  }, []);

  async function handleContactSubmit(e) {
    e.preventDefault();
    setFormFeedback({ type: '', text: '' });

    if (!form.name.trim() || !form.email.trim() || !form.message.trim()) {
      setFormFeedback({ type: 'error', text: 'Please fill in your name, email, and message.' });
      return;
    }

    setSending(true);
    try {
      const res = await fetch(`${API_URL}/api/messages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Failed to send message.');
      }
      setForm({ name: '', email: '', message: '' });
      setFormFeedback({
        type: 'success',
        text: 'Thank you! Your inquiry has been sent to the MyStudio team.',
      });
    } catch (err) {
      setFormFeedback({
        type: 'error',
        text: err.message || 'Could not reach the server. Please try again.',
      });
    } finally {
      setSending(false);
    }
  }

  return (
    <div>
      {/* Navigation — Public site: no login/password */}
      <header className="nav">
        <div className="container nav-inner">
          <a href="#top" className="brand">
            <span className="brand-badge">
              <Sparkles size={18} />
            </span>
            <span>MyStudio</span>
          </a>

          <nav className="nav-links">
            <a href="#highlights">Highlights</a>
            <a href="#feature-guide">How to Use Every Feature</a>
            <a href="#plans">Business Plans</a>
            <a href="#contact">Contact</a>
          </nav>

          <div className="nav-cta">
            <a href="#feature-guide" className="btn btn-secondary">
              Feature Guide
            </a>
            <a href={BUSINESS_PORTAL_URL} className="btn btn-primary">
              <Briefcase size={16} /> Business Portal
            </a>
          </div>
        </div>
      </header>

      {/* Hero */}
      <section id="top" className="hero">
        <div className="container">
          <div className="pill">
            <Sparkles size={14} /> Live Studio + Built-In Video Editor for Windows & macOS
          </div>
          <h1>
            Teach, Stream, and Edit with{' '}
            <span className="gradient-text">Studio-Grade AI Power</span>
          </h1>
          <p>
            MyStudio combines multi-layer live scenes, real-time Virtual Background &amp; Chroma Key,
            AI Auto-Framing, an AI Studio Copilot, and a non-destructive video editor in one fast
            desktop app.
          </p>
          <div className="hero-actions">
            <a href="#feature-guide" className="btn btn-primary">
              Explore Every Feature &amp; How-To Guide
            </a>
            <a href="#contact" className="btn btn-secondary">
              Request Team Demo
            </a>
          </div>

          <div className="hero-preview">
            <div className="preview-topbar">
              <div className="dots">
                <span />
                <span />
                <span />
              </div>
              <span>MyStudio Desktop Workspace — Live + Editor</span>
              <span>No Account Required to Browse</span>
            </div>
            <div className="preview-grid">
              <div className="preview-pane">
                <h4>
                  <Layers size={14} /> Sources &amp; Effects
                </h4>
                <div className="mini-item">
                  <span>Camera (Virtual BG)</span>
                  <span style={{ color: '#60a5fa' }}>ON</span>
                </div>
                <div className="mini-item">
                  <span>Lecture Slides (PPT)</span>
                  <span style={{ color: '#10b981' }}>Active</span>
                </div>
                <div className="mini-item">
                  <span>Auto-Framing</span>
                  <span style={{ color: '#10b981' }}>ON</span>
                </div>
                <div className="mini-item">
                  <span>Chroma Key Brush</span>
                  <span>Ready</span>
                </div>
              </div>

              <div className="stage-center">
                <span className="live-tag">LIVE PREVIEW</span>
                <MonitorPlay size={44} color="#60a5fa" style={{ marginBottom: 12 }} />
                <strong style={{ fontSize: '1.05rem', marginBottom: 6 }}>
                  Unified Output: Preview, Record, Stream &amp; Virtual Cam
                </strong>
                <span style={{ color: '#94a3b8', fontSize: '0.88rem' }}>
                  What you see on the canvas is exactly what your audience receives.
                </span>
              </div>

              <div className="preview-pane">
                <h4>
                  <Bot size={14} /> AI Studio Copilot
                </h4>
                <div className="mini-item">
                  <span>&ldquo;Load PDF in Preset 5&rdquo;</span>
                </div>
                <div className="mini-item">
                  <span>&ldquo;Enable Background Blur&rdquo;</span>
                </div>
                <div className="mini-item">
                  <span>&ldquo;Switch to Preset 2&rdquo;</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Highlights */}
      <section id="highlights" className="section">
        <div className="container">
          <div className="section-header">
            <h2>Why Teams &amp; Educators Choose MyStudio</h2>
            <p>
              Built for classrooms, studios, and business training teams—with no steep learning
              curve.
            </p>
          </div>
          <div className="cards-grid">
            <div className="card">
              <div className="card-icon">
                <Wand2 size={20} />
              </div>
              <h3>Clean Background Replacement</h3>
              <p>
                Person segmentation protects hair, skin, clothes, and earphones while blurring or
                replacing messy rooms—even with wrinkled green screens.
              </p>
            </div>
            <div className="card">
              <div className="card-icon">
                <Layers size={20} />
              </div>
              <h3>5 Instant Scene Presets</h3>
              <p>
                Prepare your camera, PDF, PPT, and screen layouts before class and switch seamlessly
                during live delivery.
              </p>
            </div>
            <div className="card">
              <div className="card-icon">
                <Bot size={20} />
              </div>
              <h3>AI Copilot Built In</h3>
              <p>
                Ask AI to add files to presets, adjust settings, or guide you through any studio
                workflow in seconds.
              </p>
            </div>
            <div className="card">
              <div className="card-icon">
                <Film size={20} />
              </div>
              <h3>Non-Destructive Editor</h3>
              <p>
                Your original recording is never overwritten. Edit trims and overlays in project
                files and export cleanly.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Interactive Feature-by-Feature Guide */}
      <section id="feature-guide" className="section">
        <div className="container">
          <div className="section-header">
            <h2>How to Use Every Feature in MyStudio</h2>
            <p>
              Select any feature below to view its step-by-step walkthrough and screenshot preview.
            </p>
          </div>

          <div className="guide-layout">
            <div className="feature-tabs" role="tablist" aria-label="MyStudio Features">
              {FEATURES.map((feature) => {
                const Icon = feature.icon;
                const active = feature.id === activeFeature.id;
                return (
                  <button
                    key={feature.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    className={`feature-tab ${active ? 'active' : ''}`}
                    onClick={() => setActiveFeatureId(feature.id)}
                  >
                    <Icon size={20} color={active ? '#60a5fa' : '#94a3b8'} />
                    <span>
                      <span className="feature-tab-title">{feature.title}</span>
                      <span className="feature-tab-sub">{feature.subtitle}</span>
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="guide-detail">
              <div className="guide-detail-head">
                <div>
                  <h3>{activeFeature.title}</h3>
                  <p>{activeFeature.summary}</p>
                </div>
              </div>

              <ScreenshotPreview feature={activeFeature} />

              <h4 style={{ marginBottom: 12, fontSize: '1rem' }}>Step-by-Step Instructions</h4>
              <div className="steps-list">
                {activeFeature.steps.map((step, index) => (
                  <div key={step} className="step-card">
                    <span className="step-num">{index + 1}</span>
                    <span>{step}</span>
                  </div>
                ))}
              </div>

              <div className="tip-box">{activeFeature.tip}</div>
            </div>
          </div>
        </div>
      </section>

      {/* Business Plans (Public Showcase) */}
      <section id="plans" className="section">
        <div className="container">
          <div className="section-header">
            <h2>Business &amp; Organization Licensing</h2>
            <p>
              MyStudio is built for organizations and teams. Business owners manage seats, employee
              permissions, and devices from the Business Portal.
            </p>
          </div>

          {plansError && <div className="alert alert-error">{plansError}</div>}

          <div className="cards-grid">
            {(plans.length > 0
              ? plans
              : [
                  {
                    id: 'starter',
                    name: 'Starter Team',
                    price: '$29',
                    period: '/month',
                    features: ['Up to 5 team devices', 'Full Live Studio & Editor', 'Email support'],
                  },
                  {
                    id: 'business',
                    name: 'Business Pro',
                    price: '$79',
                    period: '/month',
                    features: [
                      'Up to 25 team devices',
                      'Owner & Employee role controls',
                      'Priority onboarding',
                    ],
                  },
                ]
            ).map((plan) => (
              <div key={plan.id || plan.name} className="card">
                <h3>{plan.name}</h3>
                <div className="price">
                  {plan.price} <span>{plan.period || '/month'}</span>
                </div>
                <ul className="plan-features">
                  {(plan.features || []).map((item) => (
                    <li key={item}>
                      <CheckCircle2 size={16} color="#10b981" />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
                <a href={BUSINESS_PORTAL_URL} className="btn btn-secondary" style={{ width: '100%' }}>
                  Open Business Portal
                </a>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Public Contact / Inquiry Form */}
      <section id="contact" className="section">
        <div className="container">
          <div className="contact-grid">
            <div className="card">
              <h2 style={{ marginBottom: 10 }}>Talk to the MyStudio Team</h2>
              <p style={{ color: '#94a3b8', marginBottom: 18 }}>
                Want a live walkthrough for your school, studio, or company? Send us a message—no
                account or login required.
              </p>
              <div className="mini-item">
                <span>Direct Email</span>
                <strong style={{ color: '#93c5fd' }}>{contactEmail}</strong>
              </div>
              <div className="mini-item">
                <span>Already a Business Customer?</span>
                <a href={BUSINESS_PORTAL_URL} style={{ color: '#60a5fa', fontWeight: 600 }}>
                  Go to Business Portal →
                </a>
              </div>
            </div>

            <form className="card" onSubmit={handleContactSubmit}>
              <h3 style={{ marginBottom: 14 }}>Send an Inquiry</h3>

              {formFeedback.text && (
                <div
                  className={`alert ${
                    formFeedback.type === 'error' ? 'alert-error' : 'alert-success'
                  }`}
                >
                  {formFeedback.text}
                </div>
              )}

              <div className="form-group">
                <label htmlFor="contact-name">Your Name</label>
                <input
                  id="contact-name"
                  type="text"
                  placeholder="Enter your name"
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                />
              </div>

              <div className="form-group">
                <label htmlFor="contact-email">Work Email</label>
                <input
                  id="contact-email"
                  type="email"
                  placeholder="you@company.com"
                  value={form.email}
                  onChange={(e) => setForm({ ...form, email: e.target.value })}
                />
              </div>

              <div className="form-group">
                <label htmlFor="contact-message">How can we help?</label>
                <textarea
                  id="contact-message"
                  rows={4}
                  placeholder="Tell us about your team size or questions..."
                  value={form.message}
                  onChange={(e) => setForm({ ...form, message: e.target.value })}
                />
              </div>

              <button type="submit" className="btn btn-primary" disabled={sending}>
                <Send size={16} /> {sending ? 'Sending...' : 'Send Message'}
              </button>
            </form>
          </div>
        </div>
      </section>

      <footer className="footer">
        <div className="container">
          MyStudio Public Showcase &amp; Feature Guide — Built for Windows &amp; macOS Creators and
          Organizations.
        </div>
      </footer>
    </div>
  );
}

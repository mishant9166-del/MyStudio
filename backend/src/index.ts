import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import session from 'express-session';
import passport from 'passport';
import { Strategy as FacebookStrategy } from 'passport-facebook';
// @ts-ignore
import { Strategy as YoutubeStrategy } from 'passport-youtube-v3';
// @ts-ignore
import { Strategy as TwitchStrategy } from 'passport-twitch-new';

// Load environment variables
dotenv.config();

const app = express();
const PORT = process.env.PORT || 3001;

// Middleware
app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

app.use(session({
  secret: process.env.SESSION_SECRET || 'super-secret-studio-key',
  resave: false,
  saveUninitialized: false
}));

app.use(passport.initialize());
app.use(passport.session());

// Passport serialization
passport.serializeUser((user: any, done) => {
  done(null, user);
});
passport.deserializeUser((user: any, done) => {
  done(null, user);
});

// Keep track of configured strategies
const configuredStrategies = new Set<string>();

// Configure Strategies
if (process.env.FACEBOOK_CLIENT_ID && process.env.FACEBOOK_CLIENT_SECRET) {
  passport.use(new FacebookStrategy({
    clientID: process.env.FACEBOOK_CLIENT_ID,
    clientSecret: process.env.FACEBOOK_CLIENT_SECRET,
    callbackURL: `http://localhost:${PORT}/v1/auth/facebook/callback`,
    profileFields: ['id', 'displayName', 'email']
  }, (accessToken: string, refreshToken: string, profile: any, done: any) => {
    return done(null, { provider: 'facebook', id: profile.id, name: profile.displayName, email: profile.emails?.[0]?.value, token: accessToken });
  }));
  configuredStrategies.add('facebook');
}

if (process.env.YOUTUBE_CLIENT_ID && process.env.YOUTUBE_CLIENT_SECRET) {
  passport.use(new YoutubeStrategy({
    clientID: process.env.YOUTUBE_CLIENT_ID,
    clientSecret: process.env.YOUTUBE_CLIENT_SECRET,
    callbackURL: `http://localhost:${PORT}/v1/auth/youtube/callback`,
    scope: ['https://www.googleapis.com/auth/youtube.readonly']
  }, (accessToken: string, refreshToken: string, profile: any, done: any) => {
    return done(null, { provider: 'youtube', id: profile.id, name: profile.displayName, token: accessToken });
  }));
  configuredStrategies.add('youtube');
}

if (process.env.TWITCH_CLIENT_ID && process.env.TWITCH_CLIENT_SECRET) {
  passport.use(new TwitchStrategy({
    clientID: process.env.TWITCH_CLIENT_ID,
    clientSecret: process.env.TWITCH_CLIENT_SECRET,
    callbackURL: `http://localhost:${PORT}/v1/auth/twitch/callback`,
    scope: ['user_read']
  }, (accessToken: string, refreshToken: string, profile: any, done: any) => {
    return done(null, { provider: 'twitch', id: profile.id, name: profile.display_name, email: profile.email, token: accessToken });
  }));
  configuredStrategies.add('twitch');
}

// Routes
app.get('/health', (req, res) => {
  res.json({ status: 'ok' });
});

// Auth Status Store for Desktop App Polling
const authStatus: Record<string, any> = {};

// OAuth Routes
const providers = ['facebook', 'youtube', 'twitch'];

providers.forEach(provider => {
  app.get(`/v1/auth/${provider}`, (req, res, next) => {
    // Check if strategy is configured
    if (!configuredStrategies.has(provider)) {
      return res.status(500).send(`Strategy for ${provider} is not configured. Missing API keys in .env. Please configure FACEBOOK_CLIENT_ID, etc.`);
    }
    passport.authenticate(provider)(req, res, next);
  });

  app.get(`/v1/auth/${provider}/callback`, passport.authenticate(provider, { failureRedirect: '/v1/auth/error' }), (req, res) => {
    const user: any = req.user;
    if (user) {
      authStatus[provider] = user;
    }
    
    const successHtml = `
      <!DOCTYPE html>
      <html>
        <head>
          <title>Success</title>
          <style>
            body { font-family: sans-serif; display: flex; justify-content: center; align-items: center; height: 100vh; background: #f8fafc; margin: 0; }
            .card { text-align: center; }
            h2 { color: #10b981; }
          </style>
        </head>
        <body>
          <div class="card">
            <h2>Authentication Successful!</h2>
            <p>Connected as <strong>${user?.name || user?.email || 'User'}</strong>.</p>
            <p>You may now close this tab and return to the app.</p>
          </div>
        </body>
      </html>
    `;
    res.send(successHtml);
  });
});

// Error route
app.get('/v1/auth/error', (req, res) => {
  res.status(401).send('Authentication failed');
});

// Polling endpoint for the desktop app
app.get('/v1/auth/:provider/poll', (req, res) => {
  const provider = req.params.provider;
  if (authStatus[provider]) {
    const user = authStatus[provider];
    delete authStatus[provider]; // Clear it
    return res.json({ success: true, user });
  }
  res.json({ success: false });
});

// Start server
app.listen(PORT, () => {
  console.log(`Backend server running on http://localhost:${PORT}`);
});

require('dotenv').config();
const express = require('express');
const cors = require('cors');
const mongoose = require('mongoose');

const License = require('./models/License');
const Device = require('./models/Device');
const Transaction = require('./models/Transaction');
const Plan = require('./models/Plan');
const Activity = require('./models/Activity');
const ContactSettings = require('./models/ContactSettings');
const Message = require('./models/Message');

const User = require('./models/User');
const BusinessClient = require('./models/BusinessClient');
const bcrypt = require('bcryptjs');

const session = require('express-session');
const passport = require('passport');
const GoogleStrategy = require('passport-google-oauth20').Strategy;
const FacebookStrategy = require('passport-facebook').Strategy;
const TwitterStrategy = require('passport-twitter').Strategy;

const app = express();
app.use(cors());
app.use(express.json());
app.use(session({
    secret: process.env.SESSION_SECRET || 'mystudio_secret',
    resave: false,
    saveUninitialized: true
}));
app.use(passport.initialize());
app.use(passport.session());

passport.serializeUser((user, done) => done(null, user));
passport.deserializeUser((user, done) => done(null, user));

const generateId = () => Math.random().toString(36).substring(2, 10);

async function handleOAuthLogin(profile, email, done) {
    try {
        if (!email) email = `${profile.id}@oauth.mystudio.com`;
        let user = await User.findOne({ email });
        if (!user) {
            user = new User({
                name: profile.displayName || profile.username || 'OAuth User',
                email: email,
                user_id: generateId(),
                password: await bcrypt.hash(generateId(), 10)
            });
            await user.save();
        }
        if (user.status === 'Inactive') return done(null, false, { message: "Account blocked" });
        return done(null, user);
    } catch (err) {
        return done(err);
    }
}

passport.use(new GoogleStrategy({
    clientID: process.env.GOOGLE_CLIENT_ID,
    clientSecret: process.env.GOOGLE_CLIENT_SECRET,
    callbackURL: "http://localhost:3001/v1/auth/google/callback"
  },
  async (accessToken, refreshToken, profile, done) => {
    const email = profile.emails && profile.emails[0] ? profile.emails[0].value : null;
    return handleOAuthLogin(profile, email, done);
  }
));

passport.use(new FacebookStrategy({
    clientID: process.env.FACEBOOK_APP_ID,
    clientSecret: process.env.FACEBOOK_APP_SECRET,
    callbackURL: "http://localhost:3001/v1/auth/facebook/callback",
    profileFields: ['id', 'displayName', 'emails']
  },
  async (accessToken, refreshToken, profile, done) => {
    const email = profile.emails && profile.emails[0] ? profile.emails[0].value : null;
    return handleOAuthLogin(profile, email, done);
  }
));

passport.use(new TwitterStrategy({
    consumerKey: process.env.TWITTER_CONSUMER_KEY,
    consumerSecret: process.env.TWITTER_CONSUMER_SECRET,
    callbackURL: "http://localhost:3001/v1/auth/twitter/callback",
    includeEmail: true
  },
  async (token, tokenSecret, profile, done) => {
    const email = profile.emails && profile.emails[0] ? profile.emails[0].value : null;
    return handleOAuthLogin(profile, email, done);
  }
));

const PORT = process.env.PORT || 3000;

// Connect to MongoDB
mongoose.connect(process.env.MONGODB_URI || 'mongodb://localhost:27017/mystudio')
  .then(() => console.log('Connected to MongoDB'))
  .catch(err => console.error('Could not connect to MongoDB:', err));

async function logActivity(title, description, type = 'primary') {
    try {
        const activity = new Activity({ title, description, type });
        await activity.save();
    } catch (err) {
        console.error("Failed to log activity:", err);
    }
}

// ==========================================
// CLIENT API (For MyStudio Software)
// ==========================================

// --- Authentication ---
// OAuth Routes
app.get('/v1/auth/google', passport.authenticate('google', { scope: ['profile', 'email'] }));
app.get('/v1/auth/google/callback', 
    passport.authenticate('google', { failureRedirect: '/v1/auth/fail' }),
    (req, res) => renderAuthSuccess(req, res)
);

app.get('/v1/auth/facebook', passport.authenticate('facebook', { scope: ['email'] }));
app.get('/v1/auth/facebook/callback', 
    passport.authenticate('facebook', { failureRedirect: '/v1/auth/fail' }),
    (req, res) => renderAuthSuccess(req, res)
);

app.get('/v1/auth/twitter', passport.authenticate('twitter'));
app.get('/v1/auth/twitter/callback', 
    passport.authenticate('twitter', { failureRedirect: '/v1/auth/fail' }),
    (req, res) => renderAuthSuccess(req, res)
);

app.get('/v1/auth/fail', (req, res) => res.send('<script>window.opener.postMessage({ type: "AUTH_ERROR" }, "*"); window.close();</script>'));

function renderAuthSuccess(req, res) {
    const userData = {
        name: req.user.name,
        email: req.user.email,
        phone: req.user.phone,
        user_id: req.user.user_id
    };
    res.send(`<script>window.opener.postMessage({ type: "AUTH_SUCCESS", user: ${JSON.stringify(userData)} }, "*"); window.close();</script>`);
}

// Local Auth Routes
app.post('/v1/auth/register', async (req, res) => {
    try {
        const { email, phone, password, name } = req.body;
        if ((!email && !phone) || !password) return res.status(400).json({ error: "Email/Phone and password required" });
        
        if (email && !email.includes('@')) {
            return res.status(400).json({ error: "Invalid Email Address" });
        }
        if (phone && !/^\d{10}$/.test(phone)) {
            return res.status(400).json({ error: "Phone number must be 10 digits" });
        }
        
        let query = [];
        if (email) query.push({ email });
        if (phone) query.push({ phone });
        
        const existing = await User.findOne({ $or: query });
        if (existing) return res.status(400).json({ error: "User already exists" });

        const hashedPassword = await bcrypt.hash(password, 10);
        const user_id = `TR-U${Math.random().toString(36).substring(2, 8).toUpperCase()}`;

        const newUser = new User({ 
            password: hashedPassword, 
            name, 
            phone,
            user_id 
        });
        
        if (email) newUser.email = email;
        
        await newUser.save();

        res.json({ success: true, user_id, name, phone });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/v1/auth/login', async (req, res) => {
    try {
        const { email_or_phone, password } = req.body;
        const isPhone = /^\d{10}$/.test(email_or_phone);
        const query = isPhone ? { phone: email_or_phone } : { email: email_or_phone };
        
        const user = await User.findOne(query);
        if (!user) return res.status(400).json({ error: "Invalid credentials" });

        const isMatch = await bcrypt.compare(password, user.password);
        if (!isMatch) return res.status(400).json({ error: "Invalid credentials" });

        if (user.status === 'Inactive') return res.status(403).json({ error: "Your account is blocked by the MyStudio admin." });

        res.json({ success: true, user_id: user.user_id, name: user.name, phone: user.phone, email: user.email });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/v1/auth/password', async (req, res) => {
    try {
        const { email, current_password, new_password } = req.body;
        const user = await User.findOne({ email });
        if (!user) return res.status(400).json({ error: "User not found" });

        const isMatch = await bcrypt.compare(current_password, user.password);
        if (!isMatch) return res.status(400).json({ error: "Incorrect current password" });

        user.password = await bcrypt.hash(new_password, 10);
        await user.save();

        res.json({ success: true, message: "Password updated successfully" });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/v1/auth/phone', async (req, res) => {
    try {
        const { email, phone, user_id } = req.body;
        if (!phone || !/^\d{10}$/.test(phone)) return res.status(400).json({ error: "Invalid phone number" });
        
        const query = user_id ? { user_id } : { email };
        const user = await User.findOne(query);
        if (!user) return res.status(400).json({ error: "User not found" });

        user.phone = phone;
        await user.save();

        res.json({ success: true, message: "Phone number updated successfully" });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/v1/auth/email', async (req, res) => {
    try {
        const { user_id, email, new_email } = req.body;
        if (!new_email || !new_email.includes('@')) return res.status(400).json({ error: "Invalid email address" });
        
        const query = user_id ? { user_id } : { email };
        const user = await User.findOne(query);
        if (!user) return res.status(400).json({ error: "User not found" });

        // Check if new email is already used by someone else
        const existing = await User.findOne({ email: new_email });
        if (existing && existing._id.toString() !== user._id.toString()) {
            return res.status(400).json({ error: "Email already in use" });
        }

        user.email = new_email;
        await user.save();

        res.json({ success: true, message: "Email updated successfully" });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/v1/licenses/buy', async (req, res) => {
    try {
        const { user_id, plan } = req.body;
        const user = await User.findOne({ user_id });
        if (!user) return res.status(400).json({ error: "User not found" });

        const nextYear = new Date();
        nextYear.setFullYear(nextYear.getFullYear() + 1);
        
        const newLicense = new License({
            license_key: `TR-${Math.random().toString(36).substring(2, 10).toUpperCase()}`,
            user_name: user.name || user.email,
            user_email: user.email,
            user_id: user.user_id,
            plan: plan || 'Pro Monthly',
            status: 'Active',
            expiry_date: nextYear
        });
        await newLicense.save();

        res.json({ success: true, license: newLicense });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.get('/v1/licenses/status/:user_id', async (req, res) => {
    try {
        const license = await License.findOne({ user_id: req.params.user_id }).sort({ createdAt: -1 });
        if (!license) return res.json({ status: 'No License', plan: 'No Active Plan' });
        
        let currentStatus = license.status;
        if (license.expiry_date) {
            const expiry = new Date(license.expiry_date);
            expiry.setUTCHours(23, 59, 59, 999);
            if (new Date() > expiry && currentStatus === 'Active') {
                currentStatus = 'Expired';
            }
        }
        res.json({ status: currentStatus, plan: license.plan, expiry_date: license.expiry_date });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/v1/verify-license', async (req, res) => {
    try {
        const { user_id, device_id, software_version } = req.body;

        if (!device_id) {
            return res.status(400).json({ error: "device_id is required" });
        }

        const user = await User.findOne({ user_id: user_id });
        if (user && user.status === 'Inactive') {
            console.log(`[VERIFY] Device ${device_id} - Status: BLOCKED_BY_ADMIN`);
            return res.json({ status: 'BLOCKED_BY_ADMIN', expiry_date: '' });
        }

        // Fetch ALL licenses for the user
        const licenses = await License.find({ user_id: user_id });
        
        let totalDevicesAllowed = 0;
        let furthestExpiry = null;
        let hasActiveLicense = false;

        // Process all active licenses to find total devices allowed and furthest expiry
        licenses.forEach(license => {
            let currentStatus = license.status;
            if (license.expiry_date) {
                const expiry = new Date(license.expiry_date);
                expiry.setUTCHours(23, 59, 59, 999);
                if (new Date() > expiry && currentStatus === 'Active') {
                    currentStatus = 'EXPIRED';
                }
            }

            if (currentStatus === 'Active') {
                hasActiveLicense = true;
                totalDevicesAllowed += (license.devices_allowed || 1);
                
                if (license.expiry_date) {
                    const exp = new Date(license.expiry_date);
                    if (furthestExpiry !== 'Lifetime') {
                        if (!furthestExpiry || exp > furthestExpiry) {
                            furthestExpiry = exp;
                        }
                    }
                } else {
                    furthestExpiry = 'Lifetime'; // Lifetime license overrides
                }
            }
        });

        if (hasActiveLicense) {
            // Count currently registered devices
            const connectedDevicesCount = await Device.countDocuments({ user_id: user_id });
            
            // See if this device is already registered to ANY user
            let device = await Device.findOne({ device_id: device_id });

            if (!device || device.user_id !== user_id) {
                // Check limit for this user
                if (connectedDevicesCount >= totalDevicesAllowed) {
                    console.log(`[VERIFY] Device ${device_id} - Status: DEVICE_LIMIT_REACHED (Limit: ${totalDevicesAllowed})`);
                    return res.json({ status: 'DEVICE_LIMIT_REACHED', expiry_date: furthestExpiry === 'Lifetime' ? null : furthestExpiry });
                }
                
                // Auto-Register since it's under the limit
                const realName = user ? user.name : 'AutoRegisteredUser';
                if (device) {
                    // Update existing device to new user
                    device.user_id = user_id;
                    device.user_name = realName;
                    device.obs_version = software_version || device.obs_version;
                    await device.save();
                } else {
                    // Create new device
                    device = new Device({
                        device_id: device_id,
                        user_name: realName,
                        user_id: user_id,
                        status: 'Online',
                        obs_version: software_version || 'Unknown'
                    });
                    await device.save();
                }
                console.log(`[REGISTER] Device ${device_id} registered for ${realName}. Total allowed: ${totalDevicesAllowed}`);
            }

            console.log(`[VERIFY] Device ${device_id} - Status: Active`);
            return res.json({ status: 'Active', expiry_date: furthestExpiry === 'Lifetime' ? null : furthestExpiry });
        } else {
            console.log(`[VERIFY] Device ${device_id} - Status: Inactive (No active licenses)`);
            return res.json({ status: 'Inactive', expiry_date: '' });
        }
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: "Internal server error" });
    }
});

// ==========================================
// ADMIN DASHBOARD API
// ==========================================

// Users
app.get('/api/users', async (req, res) => {
    try {
        const businessClients = await BusinessClient.find({}, 'client_id').lean();
        const businessClientIds = businessClients.map(c => c.client_id);
        
        const users = await User.find({ user_id: { $nin: businessClientIds } }).sort({ createdAt: -1 }).lean();
        const licenses = await License.find().sort({ createdAt: -1 }).lean();
        const allDevices = await Device.find().lean();
        
        const usersWithPlan = users.map(user => {
            const userLicenses = licenses.filter(l => l.user_id === user.user_id);
            const license = userLicenses.length > 0 ? userLicenses[0] : null;
            let displayPlan = '-';
            let computedLicenseStatus = 'Active';
            
            const devicesConnected = allDevices.filter(d => d.user_id === user.user_id).length;
            
            let totalDevicesAllowed = 0;
            const computedUserLicenses = userLicenses.map(ul => {
                let status = ul.status || 'Active';
                if (user.status === 'Inactive') {
                    status = 'Blocked';
                } else if (ul.expiry_date) {
                    const expiry = new Date(ul.expiry_date);
                    expiry.setUTCHours(23, 59, 59, 999);
                    if (expiry < new Date()) {
                        status = 'Expired';
                    }
                }
                
                if (status === 'Active') {
                    totalDevicesAllowed += (ul.devices_allowed || 1);
                }
                
                return { ...ul, computedStatus: status };
            });

            if (license) {
                if (user.status === 'Inactive') {
                    computedLicenseStatus = 'Blocked';
                } else {
                    computedLicenseStatus = license.status || 'Active';
                }

                if (license.expiry_date) {
                    const expiry = new Date(license.expiry_date);
                    expiry.setUTCHours(23, 59, 59, 999);
                    if (expiry < new Date()) {
                        displayPlan = 'Expired';
                        computedLicenseStatus = 'Expired';
                    } else {
                        displayPlan = license.plan;
                    }
                } else {
                    displayPlan = license.plan;
                }
            }
            
            return {
                ...user,
                plan: displayPlan,
                status: user.status || 'Active',
                subscription: license ? { ...license, status: computedLicenseStatus } : null,
                allSubscriptions: computedUserLicenses,
                devices_connected: devicesConnected,
                total_devices_allowed: totalDevicesAllowed
            };
        });
        res.json(usersWithPlan);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// Licenses
app.get('/api/licenses', async (req, res) => {
    try {
        const licenses = await License.find().sort({ createdAt: -1 }).lean();
        const users = await User.find().lean();
        const allDevices = await Device.find().lean();
        
        const userMap = {};
        users.forEach(u => {
            userMap[u.user_id] = u;
        });
        
        // Group licenses by user to calculate total allowed across their active licenses
        const userTotalAllowed = {};
        licenses.forEach(license => {
            const user = userMap[license.user_id];
            let status = 'Active';
            if (user && user.status === 'Inactive') {
                status = 'Blocked';
            } else if (license.expiry_date) {
                const expiry = new Date(license.expiry_date);
                expiry.setUTCHours(23, 59, 59, 999);
                if (expiry < new Date()) {
                    status = 'Expired';
                }
            }
            if (status === 'Active') {
                if (!userTotalAllowed[license.user_id]) userTotalAllowed[license.user_id] = 0;
                userTotalAllowed[license.user_id] += (license.devices_allowed || 1);
            }
        });

        const userConnected = {};
        allDevices.forEach(d => {
            if (!userConnected[d.user_id]) userConnected[d.user_id] = 0;
            userConnected[d.user_id]++;
        });
        
        const licensesWithStatus = licenses.map(license => {
            const user = userMap[license.user_id];
            let calculatedStatus = 'Active';
            
            if (user && user.status === 'Inactive') {
                calculatedStatus = 'Blocked';
            } else if (license.expiry_date) {
                const expiry = new Date(license.expiry_date);
                expiry.setUTCHours(23, 59, 59, 999);
                if (expiry < new Date()) {
                    calculatedStatus = 'Expired';
                } else {
                    calculatedStatus = 'Active';
                }
            } else {
                calculatedStatus = 'Active';
            }
            
            return {
                ...license,
                status: calculatedStatus,
                devices_connected: userConnected[license.user_id] || 0,
                total_devices_allowed: userTotalAllowed[license.user_id] || 0
            };
        });
        
        res.json(licensesWithStatus);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.delete('/api/licenses/:id', async (req, res) => {
    try {
        const license = await License.findById(req.params.id);
        if (!license) return res.status(404).json({ error: 'License not found' });
        
        await License.findByIdAndDelete(req.params.id);
        
        await logActivity(
            "License deleted",
            `License Key: ${license.license_key}`,
            "danger"
        );
        
        res.json({ success: true, message: "License deleted successfully" });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/users/:id/status', async (req, res) => {
    try {
        const user = await User.findById(req.params.id);
        if (!user) return res.status(404).json({ error: 'User not found' });
        
        user.status = req.body.status;
        await user.save();
        
        await logActivity(
            user.status === 'Active' ? "User unblocked" : "User blocked",
            `User ID: ${user.user_id}`,
            user.status === 'Active' ? "success" : "danger"
        );
        
        res.json(user);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.delete('/api/users/:id', async (req, res) => {
    try {
        const user = await User.findById(req.params.id);
        if (!user) return res.status(404).json({ error: 'User not found' });
        
        // Delete associated licenses
        await License.deleteMany({ user_id: user.user_id });
        
        // Delete associated devices
        await Device.deleteMany({ user_id: user.user_id });
        
        // Delete the user
        await User.findByIdAndDelete(req.params.id);
        
        await logActivity(
            "User deleted",
            `User ID: ${user.user_id}`,
            "danger"
        );
        
        res.json({ success: true, message: "User deleted successfully" });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// Business Clients
app.get('/api/business-clients', async (req, res) => {
    try {
        const clients = await BusinessClient.find().sort({ createdAt: -1 }).lean();
        const licenses = await License.find().lean();
        const allDevices = await Device.find().lean();
        
        const clientsWithSubscriptions = clients.map(client => {
            const clientLicenses = licenses.filter(l => l.user_id === client.client_id);
            const devicesConnected = allDevices.filter(d => d.user_id === client.client_id).length;
            
            let totalDevicesAllowed = 0;
            const computedLicenses = clientLicenses.map(ul => {
                let status = ul.status || 'Active';
                if (client.status === 'Inactive') {
                    status = 'Blocked';
                } else if (ul.expiry_date) {
                    const expiry = new Date(ul.expiry_date);
                    expiry.setUTCHours(23, 59, 59, 999);
                    if (expiry < new Date()) {
                        status = 'Expired';
                    }
                }
                
                if (status === 'Active') {
                    totalDevicesAllowed += (ul.devices_allowed || 1);
                }
                
                return { ...ul, computedStatus: status };
            });
            return {
                ...client,
                allSubscriptions: computedLicenses,
                devices_connected: devicesConnected,
                total_devices_allowed: totalDevicesAllowed
            };
        });
        
        res.json(clientsWithSubscriptions);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/business-clients', async (req, res) => {
    try {
        const { company_name, contact_name, email, phone, password, plan, client_id } = req.body;
        const generated_client_id = client_id || `BC-${Math.random().toString(36).substring(2, 8).toUpperCase()}`;

        if (password && email) {
            let user = await User.findOne({ email });
            if (user) return res.status(400).json({ error: 'Email already exists.' });
            if (phone) {
                let userByPhone = await User.findOne({ phone });
                if (userByPhone) return res.status(400).json({ error: 'Phone number already exists.' });
            }
            const hashedPassword = await bcrypt.hash(password, 10);
            user = new User({
                email,
                name: contact_name || company_name,
                password: hashedPassword,
                user_id: generated_client_id,
                phone,
                status: 'Active'
            });
            await user.save();
        }

        if (plan) {
            const planDoc = await Plan.findOne({ name: plan });
            const expiryDate = new Date();
            const daysToAdd = (planDoc && planDoc.duration_days) ? planDoc.duration_days - 1 : 29;
            expiryDate.setDate(expiryDate.getDate() + daysToAdd);
            
            const license = new License({
                license_key: `TR-${Math.random().toString(36).substring(2, 10).toUpperCase()}`,
                user_name: contact_name || company_name,
                user_email: email,
                user_id: generated_client_id,
                plan: plan,
                status: 'Active',
                expiry_date: expiryDate,
                devices_allowed: planDoc ? planDoc.no_of_devices : 1
            });
            await license.save();
        }

        const newClient = new BusinessClient({
            client_id: generated_client_id, company_name, contact_name, email, phone, plan
        });
        await newClient.save();
        
        await logActivity("New Business Client Added", `Company: ${company_name}`, "success");
        res.json(newClient);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/business-clients/:id/status', async (req, res) => {
    try {
        const client = await BusinessClient.findById(req.params.id);
        if (!client) return res.status(404).json({ error: 'Client not found' });
        client.status = req.body.status;
        await client.save();
        res.json(client);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.delete('/api/business-clients/:id', async (req, res) => {
    try {
        const client = await BusinessClient.findById(req.params.id);
        if (!client) return res.status(404).json({ error: 'Client not found' });
        
        // Delete associated user
        await User.findOneAndDelete({ user_id: client.client_id });
        
        // Delete associated licenses
        await License.deleteMany({ user_id: client.client_id });
        
        // Delete associated devices
        await Device.deleteMany({ user_id: client.client_id });
        
        // Delete the business client
        await BusinessClient.findByIdAndDelete(req.params.id);
        
        await logActivity("Business Client deleted", `Client ID: ${client.client_id}`, "danger");
        
        res.json({ success: true, message: "Client deleted successfully" });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/licenses', async (req, res) => {
    try {
        const { password, ...licenseData } = req.body;
        
        // If password is provided, try to create the user if they don't exist
        if (password && licenseData.user_email) {
            let user = await User.findOne({ email: licenseData.user_email });
            if (user) {
                return res.status(400).json({ error: 'This Email ID already exists.' });
            }
            if (licenseData.phone) {
                let userByPhone = await User.findOne({ phone: licenseData.phone });
                if (userByPhone) {
                    return res.status(400).json({ error: 'This Phone Number already exists.' });
                }
            }
            const hashedPassword = await bcrypt.hash(password, 10);
            user = new User({
                email: licenseData.user_email,
                name: licenseData.user_name,
                password: hashedPassword,
                user_id: licenseData.user_id,
                phone: licenseData.phone,
                status: 'Active'
            });
            await user.save();
        }

        const newLicense = new License(licenseData);
        await newLicense.save();
        
        await logActivity("New license activated", `User ID: ${newLicense.user_id} (${newLicense.plan})`, "success");
        
        res.json(newLicense);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/licenses/:id/status', async (req, res) => {
    try {
        const { status } = req.body;
        const license = await License.findByIdAndUpdate(req.params.id, { status }, { new: true });
        res.json(license);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// Devices
app.get('/api/devices', async (req, res) => {
    try {
        const devices = await Device.find().sort({ createdAt: -1 });
        res.json(devices);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// Transactions
app.get('/api/transactions', async (req, res) => {
    try {
        const transactions = await Transaction.find().sort({ createdAt: -1 });
        res.json(transactions);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// Plans
app.get('/api/plans', async (req, res) => {
    try {
        const plans = await Plan.find().sort({ createdAt: 1 });
        res.json(plans);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/plans', async (req, res) => {
    try {
        const newPlan = new Plan(req.body);
        await newPlan.save();
        res.json(newPlan);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.put('/api/plans/:id', async (req, res) => {
    try {
        const updated = await Plan.findByIdAndUpdate(req.params.id, req.body, { new: true });
        res.json(updated);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// Purchases
app.post('/api/purchase', async (req, res) => {
    try {
        const { user_id, plan_name, duration_days, name, email } = req.body;
        
        // Find existing user and make Active, or create new user
        let user = await User.findOne({ user_id });
        if (!user) {
            user = new User({ user_id, name, email, status: 'Active' });
        } else {
            user.status = 'Active';
            if (name) user.name = name;
            if (email) user.email = email;
        }
        await user.save();
        
        // Calculate expiry date
        const expiryDate = new Date();
        const daysToAdd = duration_days ? duration_days - 1 : 29;
        expiryDate.setDate(expiryDate.getDate() + daysToAdd);

        // Create or update license
        let license = await License.findOne({ user_id });
        const expiryDateString = expiryDate.toISOString().split('T')[0]; // YYYY-MM-DD
        if (license) {
            license.plan = plan_name;
            license.status = 'Active';
            license.expiry_date = expiryDateString;
            await license.save();
            await logActivity("License renewed", `User ${user.email} renewed ${plan_name}`, "primary");
        } else {
            license = new License({
                license_key: `TR-${Math.random().toString(36).substring(2, 10).toUpperCase()}`,
                user_name: user.name || user.email || 'Unknown',
                user_email: user.email || 'Unknown',
                user_id: user.user_id,
                plan: plan_name,
                status: 'Active',
                expiry_date: expiryDateString
            });
            await license.save();
            await logActivity("New license purchased", `User ${user.email} purchased ${plan_name}`, "success");
        }

        res.json({ success: true, license });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.delete('/api/plans/:id', async (req, res) => {
    try {
        await Plan.findByIdAndDelete(req.params.id);
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// Activities
app.get('/api/activities', async (req, res) => {
    try {
        const activities = await Activity.find().sort({ createdAt: -1 }).limit(50);
        res.json(activities);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// Contact Settings
app.get('/api/contact-settings', async (req, res) => {
    try {
        let settings = await ContactSettings.findOne();
        if (!settings) {
            settings = new ContactSettings();
            await settings.save();
        }
        res.json(settings);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.put('/api/contact-settings', async (req, res) => {
    try {
        const { emails, phones, locations } = req.body;
        let settings = await ContactSettings.findOne();
        if (!settings) {
            settings = new ContactSettings();
        }
        if (emails !== undefined) settings.emails = emails;
        if (phones !== undefined) settings.phones = phones;
        if (locations !== undefined) settings.locations = locations;
        
        settings.updatedAt = Date.now();
        await settings.save();
        
        await logActivity("Contact Settings Updated", `Admin updated contact information`, "primary");
        
        res.json(settings);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// Messages (Contact Form)
app.get('/api/messages', async (req, res) => {
    try {
        const messages = await Message.find().sort({ createdAt: -1 });
        res.json(messages);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/messages', async (req, res) => {
    try {
        const newMessage = new Message(req.body);
        await newMessage.save();
        await logActivity("New Message Received", `Message from ${newMessage.email}`, "primary");
        res.json(newMessage);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.put('/api/messages/:id/status', async (req, res) => {
    try {
        const { status } = req.body;
        const message = await Message.findByIdAndUpdate(req.params.id, { status }, { new: true });
        res.json(message);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.get('/api/messages/pending/count', async (req, res) => {
    try {
        const count = await Message.countDocuments({ status: 'Unread' });
        res.json({ count });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// Analytics Summary
app.get('/api/analytics/summary', async (req, res) => {
    try {
        const totalSubscribers = await User.countDocuments({ status: { $ne: 'Inactive' } });
        const allLicenses = await License.find().lean();
        const allUsers = await User.find().lean();
        
        const userMap = {};
        allUsers.forEach(u => {
            userMap[u.user_id] = u;
        });
        
        let activeLicensesCount = 0;
        
        for (const license of allLicenses) {
            const user = userMap[license.user_id];
            let isActive = false;
            
            if (user && user.status === 'Inactive') {
                // Blocked
            } else if (license.expiry_date) {
                const expiry = new Date(license.expiry_date);
                expiry.setUTCHours(23, 59, 59, 999);
                if (expiry >= new Date()) {
                    isActive = true;
                }
            } else {
                isActive = true; // No expiry date means active
            }
            
            if (isActive) {
                activeLicensesCount++;
            }
        }
        
        const activeLicenses = activeLicensesCount;
        
        // Message Stats
        const totalMessages = await Message.countDocuments();
        const pendingMessages = await Message.countDocuments({ status: 'Unread' });

        const period = req.query.period || 'month'; // 'month', 'year'
        const chartData = [];

        if (period === 'year') {
            // "This Year" - Current calendar year from Jan to current month
            const today = new Date();
            const currentMonth = today.getMonth(); // 0 to 11
            
            for (let i = 0; i <= currentMonth; i++) {
                const d = new Date(today.getFullYear(), i, 1);
                
                const nextMonth = new Date(today.getFullYear(), i + 1, 1);
                
                const count = await License.countDocuments({
                    createdAt: { $gte: d, $lt: nextMonth }
                });
                
                chartData.push({
                    name: d.toLocaleDateString('en-US', { month: 'short' }),
                    value: count
                });
            }
        } else {
            // "This Month" - Current calendar month from 1st to today
            const today = new Date();
            const currentDay = today.getDate(); // 1 to 31
            
            for (let i = 1; i <= currentDay; i++) {
                const d = new Date();
                d.setDate(i);
                d.setHours(0,0,0,0);
                
                const nextDay = new Date(d);
                nextDay.setDate(nextDay.getDate() + 1);
                
                const count = await License.countDocuments({
                    createdAt: { $gte: d, $lt: nextDay }
                });
                
                chartData.push({
                    name: d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
                    value: count
                });
            }
        }

        res.json({
            totalSubscribers,
            activeLicenses,
            totalMessages,
            pendingMessages,
            chartData
        });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});


app.listen(PORT, () => {
    console.log(`Techris Admin Server running on http://localhost:${PORT}`);
});

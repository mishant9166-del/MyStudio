import React from 'react';
import { motion } from 'framer-motion';
import { Link } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';

export default function Terms() {
  return (
    <div style={{ minHeight: '100vh', backgroundColor: 'var(--bg-main)', color: 'var(--text-main)', fontFamily: 'var(--font-family, Outfit)' }}>
      {/* Navigation */}
      <nav style={{ display: 'flex', alignItems: 'center', padding: '24px 48px', borderBottom: '1px solid var(--border-light)' }}>
        <Link to="/" style={{ display: 'flex', alignItems: 'center', gap: '8px', color: 'var(--text-muted)', textDecoration: 'none', fontWeight: 500 }}>
          <ArrowLeft size={16} /> Back to Home
        </Link>
      </nav>

      {/* Content */}
      <main style={{ maxWidth: '800px', margin: '0 auto', padding: '64px 24px' }}>
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5 }}
        >
          <h1 style={{ fontSize: '3rem', fontWeight: 800, marginBottom: '24px', letterSpacing: '-1px' }}>Terms of Service</h1>
          <p style={{ color: 'var(--text-muted)', marginBottom: '40px' }}>Last updated: {new Date().toLocaleDateString()}</p>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '24px', lineHeight: 1.6, color: 'var(--text-muted)' }}>
            <section>
              <h2 style={{ fontSize: '1.5rem', color: 'var(--text-main)', marginBottom: '16px' }}>1. Acceptance of Terms</h2>
              <p>By accessing and using the MyStudio platform, you accept and agree to be bound by the terms and provision of this agreement. In addition, when using these particular services, you shall be subject to any posted guidelines or rules applicable to such services.</p>
            </section>

            <section>
              <h2 style={{ fontSize: '1.5rem', color: 'var(--text-main)', marginBottom: '16px' }}>2. Provision of Services</h2>
              <p>You agree and acknowledge that MyStudio is entitled to modify, improve or discontinue any of its services at its sole discretion and without notice to you even if it may result in you being prevented from accessing any information contained in it. Furthermore, you agree and acknowledge that MyStudio is entitled to provide services to you through subsidiaries or affiliated entities.</p>
            </section>

            <section>
              <h2 style={{ fontSize: '1.5rem', color: 'var(--text-main)', marginBottom: '16px' }}>3. Proprietary Rights</h2>
              <p>You acknowledge and agree that MyStudio may contain proprietary and confidential information including trademarks, service marks and patents protected by intellectual property laws and international intellectual property treaties. MyStudio authorizes you to view and make a single copy of portions of its content for offline, personal, non-commercial use. Our content may not be sold, reproduced, or distributed without our written permission.</p>
            </section>

            <section>
              <h2 style={{ fontSize: '1.5rem', color: 'var(--text-main)', marginBottom: '16px' }}>4. Termination of Agreement</h2>
              <p>The Terms of this agreement will continue to apply in perpetuity until terminated by either party without notice at any time for any reason. Terms that are to continue in perpetuity shall be unaffected by the termination of this agreement.</p>
            </section>
          </div>
        </motion.div>
      </main>
    </div>
  );
}

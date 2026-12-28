import React from 'react';
import { motion } from 'framer-motion';
import { PackageOpen } from 'lucide-react';

export default function Placeholder({ title, description }) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.5 }}
      style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', height: '60vh', textAlign: 'center' }}
    >
      <div style={{ width: '80px', height: '80px', borderRadius: '50%', background: 'rgba(124, 58, 237, 0.1)', display: 'flex', alignItems: 'center', justifyContent: 'center', marginBottom: '24px', boxShadow: '0 0 30px rgba(124, 58, 237, 0.15)' }}>
        <PackageOpen size={40} color="var(--primary)" />
      </div>
      <h1 className="page-title">{title}</h1>
      <p className="page-subtitle" style={{ maxWidth: '400px', marginTop: '8px' }}>
        {description || "This feature is currently under development. Check back soon!"}
      </p>
      
      <div className="mt-4">
        <button className="btn btn-secondary">Go Back</button>
      </div>
    </motion.div>
  );
}

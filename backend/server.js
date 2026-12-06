require('dotenv').config();
const express = require('express');
const cors = require('cors');
const mongoose = require('mongoose');

const app = express();
app.use(cors());
app.use(express.json());
app.get('/api/health', (req, res) => res.json({ ok: true, service: 'iriv-smart-factory-api' }));
app.use('/api', require('./routes'));
app.use((err, req, res, next) => res.status(err.status || 500).json({ error: err.message }));

mongoose.connect(process.env.MONGO_URI)
  .then(() => {
    console.log('MongoDB connected');
    // 0.0.0.0 so the phone (Flutter app) on the same Wi-Fi can reach this PC
    app.listen(process.env.PORT || 4000, '0.0.0.0', () =>
      console.log(`API running on http://localhost:${process.env.PORT || 4000}`));
  })
  .catch(err => { console.error('DB connection failed:', err.message); process.exit(1); });

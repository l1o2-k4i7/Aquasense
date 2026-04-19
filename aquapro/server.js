const express = require('express');
const dotenv = require('dotenv');
const path = require('path');
const connectDB = require('./config/db');
const { errorHandler } = require('./middleware/validation');
const { insertScheduledMonitoringReading } = require('./controllers/monitoringController');
const WaterMonitoringData = require('./models/WaterMonitoringData');

// Load env vars
dotenv.config();

// Connect to DB
connectDB();

const app = express();

// Body parser
app.use(express.json());
app.use(express.urlencoded({ extended: false }));

// Serve static files
app.use(express.static(path.join(__dirname, 'public')));

// API Routes
app.use('/api/projects', require('./routes/projectRoutes'));
app.use('/api/monitoring', require('./routes/monitoringRoutes'));

// Auth route — simple default credentials
app.post('/api/login', (req, res) => {
  const { username, password } = req.body;
  if (username === 'keerthi' && password === 'keerthi@18') {
    return res.json({ success: true, user: { name: 'Keerthi' } });
  }
  return res.status(401).json({ success: false, message: 'Invalid username or password' });
});

// Explicit local routes for mode paths
app.get(['/prediction', '/monitoring'], (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// Serve frontend
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// Error handler
app.use(errorHandler);

const PORT = process.env.PORT || 5000;
app.listen(PORT, () => {
  console.log(`Server running in ${process.env.NODE_ENV || 'development'} mode on port ${PORT}`);
  console.log(`Open: http://localhost:${PORT}`);
});

setInterval(async () => {
  try {
    const inserted = await insertScheduledMonitoringReading();
    if (inserted) {
      console.log(`[monitoring] inserted minute record at ${new Date().toISOString()}`);
    }
  } catch (error) {
    console.error(`[monitoring] scheduler error: ${error.message}`);
  }
}, 60 * 1000);

// Cleanup monitoring data older than 4 hours (runs every 5 minutes)
setInterval(async () => {
  try {
    const cutoff = new Date(Date.now() - 4 * 60 * 60 * 1000);
    const result = await WaterMonitoringData.deleteMany({ timestamp: { $lt: cutoff } });
    if (result.deletedCount > 0) {
      console.log(`[cleanup] removed ${result.deletedCount} old monitoring records`);
    }
  } catch (error) {
    console.error(`[cleanup] error: ${error.message}`);
  }
}, 5 * 60 * 1000);

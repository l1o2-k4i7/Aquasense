const express = require('express');
const router = express.Router();
const {
  receiveLiveReading,
  getMonitoringData,
  insertMonitoringReadingNow,
  getLatestSnapshot,
} = require('../controllers/monitoringController');
const { validateMonitoringReading } = require('../middleware/validation');

router.post('/live-reading', validateMonitoringReading, receiveLiveReading);
router.post('/insert-now', insertMonitoringReadingNow);
router.get('/data', getMonitoringData);
router.get('/live-reading', (req, res) => {
  const snap = getLatestSnapshot();
  if (!snap) return res.status(200).json({ success: true, data: null, message: 'No live data yet' });
  res.json({ success: true, data: snap });
});

module.exports = router;

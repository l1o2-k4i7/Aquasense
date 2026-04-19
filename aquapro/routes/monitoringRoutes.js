const express = require('express');
const router = express.Router();

const {
  receiveLiveReading,
  getMonitoringData,
  insertMonitoringReadingNow,
} = require('../controllers/monitoringController');
const { validateMonitoringReading } = require('../middleware/validation');

router.post('/live-reading', validateMonitoringReading, receiveLiveReading);
router.post('/insert-now', insertMonitoringReadingNow);
router.get('/data', getMonitoringData);

module.exports = router;

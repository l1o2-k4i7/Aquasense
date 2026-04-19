const mongoose = require('mongoose');

const WaterMonitoringSchema = new mongoose.Schema({
  pH: { type: Number, required: true },
  dissolvedOxygen: { type: Number, required: true },
  turbidity: { type: Number, required: true },
  temperature: { type: Number, required: true },
  ammonia: { type: Number, required: true },
  timestamp: { type: Date, default: Date.now, index: true },
}, {
  collection: 'water_monitoring_data',
  timestamps: true,
});

module.exports = mongoose.model('WaterMonitoringData', WaterMonitoringSchema);
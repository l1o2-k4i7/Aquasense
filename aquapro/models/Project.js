const mongoose = require('mongoose');

const TestSchema = new mongoose.Schema({
  waterParameters: {
    ph: { type: Number, default: 0 },
    dissolvedOxygen: { type: Number, default: 0 },
    turbidity: { type: Number, default: 0 },
    ammonia: { type: Number, default: 0 },
    temperature: { type: Number, default: 0 }
  },
  fishPrediction: {
    predictedSpecies: { type: [String], default: [] },
    removedPredators: { type: [String], default: [] },
    groupedSpecies: {
      surface: { type: [String], default: [] },
      middle: { type: [String], default: [] },
      bottom: { type: [String], default: [] },
      vegetation: { type: [String], default: [] }
    }
  },
  stackingData: {
    cultureSystem: { type: String, default: '' },
    priority: { type: String, default: '' },
    status: { type: String, default: '' },
    stockingRatio: { type: mongoose.Schema.Types.Mixed, default: {} }
  }
}, { timestamps: true });

const ProjectSchema = new mongoose.Schema({
  name: { type: String, required: [true, 'Name is required'] },
  phoneNumber: {
    type: String,
    required: [true, 'Phone number is required'],
    unique: true
  },
  email: {
    type: String,
    required: [true, 'Email is required'],
    match: [/^\S+@\S+\.\S+$/, 'Please enter a valid email']
  },
  place: { type: String, required: [true, 'Place is required'] },
  tests: { type: [TestSchema], default: [], validate: [arrayLimit, 'Maximum 10 tests allowed'] }
}, { timestamps: true });

function arrayLimit(val) {
  return val.length <= 10;
}

module.exports = mongoose.model('Project', ProjectSchema);

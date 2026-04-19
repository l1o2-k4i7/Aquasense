const http = require('http');
const Project = require('../models/Project');
const { getLatestSnapshot } = require('./monitoringController');

// ─── Helper: HTTP POST to Python bridge (no axios needed) ───────────────────
function httpPost(url, body) {
  return new Promise((resolve, reject) => {
    const data = JSON.stringify(body);
    const parsed = new URL(url);
    const options = {
      hostname: parsed.hostname,
      port: parsed.port || 80,
      path: parsed.pathname,
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(data),
      },
    };

    const req = http.request(options, (res) => {
      let raw = '';
      res.on('data', (chunk) => { raw += chunk; });
      res.on('end', () => {
        try { resolve(JSON.parse(raw)); }
        catch (e) { reject(new Error('Invalid JSON from Python bridge')); }
      });
    });

    req.on('error', reject);
    req.setTimeout(10000, () => { req.destroy(); reject(new Error('Python bridge timeout')); });
    req.write(data);
    req.end();
  });
}

// @desc    Get all projects
// @route   GET /api/projects
exports.getProjects = async (req, res) => {
  try {
    const projects = await Project.find().sort({ createdAt: -1 });
    res.status(200).json({ success: true, count: projects.length, data: projects });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Server Error', error: error.message });
  }
};

// @desc    Get single project
// @route   GET /api/projects/:id
exports.getProject = async (req, res) => {
  try {
    const project = await Project.findById(req.params.id);
    if (!project) {
      return res.status(404).json({ success: false, message: 'Project not found' });
    }
    res.status(200).json({ success: true, data: project });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Server Error', error: error.message });
  }
};

// @desc    Create project
// @route   POST /api/projects
exports.createProject = async (req, res) => {
  try {
    const { name, phoneNumber, email, place } = req.body;

    // Check for duplicate phone number
    const existing = await Project.findOne({ phoneNumber });
    if (existing) {
      return res.status(400).json({ success: false, message: 'Phone number already exists. Each project must have a unique phone number.' });
    }

    const project = await Project.create({ name, phoneNumber, email, place, tests: [] });
    res.status(201).json({ success: true, data: project });
  } catch (error) {
    if (error.code === 11000) {
      return res.status(400).json({ success: false, message: 'Phone number already exists.' });
    }
    if (error.name === 'ValidationError') {
      const messages = Object.values(error.errors).map(e => e.message);
      return res.status(400).json({ success: false, message: messages.join(', ') });
    }
    res.status(500).json({ success: false, message: 'Server Error', error: error.message });
  }
};

// @desc    Delete project
// @route   DELETE /api/projects/:id
exports.deleteProject = async (req, res) => {
  try {
    const project = await Project.findByIdAndDelete(req.params.id);
    if (!project) {
      return res.status(404).json({ success: false, message: 'Project not found' });
    }
    res.status(200).json({ success: true, data: {} });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Server Error', error: error.message });
  }
};

// @desc    Update project
// @route   PUT /api/projects/:id
exports.updateProject = async (req, res) => {
  try {
    const project = await Project.findByIdAndUpdate(req.params.id, req.body, {
      new: true,
      runValidators: true
    });
    if (!project) {
      return res.status(404).json({ success: false, message: 'Project not found' });
    }
    res.status(200).json({ success: true, data: project });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Server Error', error: error.message });
  }
};

// @desc    Add test to project
// @route   POST /api/projects/:id/tests
exports.addTest = async (req, res) => {
  try {
    const project = await Project.findById(req.params.id);
    if (!project) {
      return res.status(404).json({ success: false, message: 'Project not found' });
    }
    if (project.tests.length >= 10) {
      return res.status(400).json({ success: false, message: 'Maximum 10 tests allowed per project.' });
    }

    const testData = {
      waterParameters: req.body.waterParameters || {},
      fishPrediction: req.body.fishPrediction || {},
      stackingData: req.body.stackingData || {}
    };

    project.tests.push(testData);
    await project.save();

    res.status(201).json({ success: true, data: project });
  } catch (error) {
    if (error.name === 'ValidationError') {
      const messages = Object.values(error.errors).map(e => e.message);
      return res.status(400).json({ success: false, message: messages.join(', ') });
    }
    res.status(500).json({ success: false, message: 'Server Error', error: error.message });
  }
};

// @desc    Update a test
// @route   PUT /api/projects/:id/tests/:testId
exports.updateTest = async (req, res) => {
  try {
    const project = await Project.findById(req.params.id);
    if (!project) {
      return res.status(404).json({ success: false, message: 'Project not found' });
    }

    const test = project.tests.id(req.params.testId);
    if (!test) {
      return res.status(404).json({ success: false, message: 'Test not found' });
    }

    if (req.body.waterParameters) test.waterParameters = { ...test.waterParameters.toObject(), ...req.body.waterParameters };
    if (req.body.fishPrediction) {
      test.fishPrediction = { ...test.fishPrediction.toObject(), ...req.body.fishPrediction };
      if (req.body.fishPrediction.groupedSpecies) {
        test.fishPrediction.groupedSpecies = { ...test.fishPrediction.groupedSpecies.toObject(), ...req.body.fishPrediction.groupedSpecies };
      }
    }
    if (req.body.stackingData) test.stackingData = { ...test.stackingData.toObject(), ...req.body.stackingData };

    await project.save();
    res.status(200).json({ success: true, data: project });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Server Error', error: error.message });
  }
};

// @desc    Delete a test
// @route   DELETE /api/projects/:id/tests/:testId
exports.deleteTest = async (req, res) => {
  try {
    const project = await Project.findById(req.params.id);
    if (!project) {
      return res.status(404).json({ success: false, message: 'Project not found' });
    }

    const test = project.tests.id(req.params.testId);
    if (!test) {
      return res.status(404).json({ success: false, message: 'Test not found' });
    }

    test.deleteOne();
    await project.save();

    res.status(200).json({ success: true, data: project });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Server Error', error: error.message });
  }
};

// @desc    Get single test
// @route   GET /api/projects/:id/tests/:testId
exports.getTest = async (req, res) => {
  try {
    const project = await Project.findById(req.params.id);
    if (!project) {
      return res.status(404).json({ success: false, message: 'Project not found' });
    }

    const test = project.tests.id(req.params.testId);
    if (!test) {
      return res.status(404).json({ success: false, message: 'Test not found' });
    }

    res.status(200).json({ success: true, data: test });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Server Error', error: error.message });
  }
};

// @desc    Check if user exists by phone number
// @route   POST /api/projects/check-user
exports.checkUser = async (req, res) => {
  try {
    const { phoneNumber } = req.body;
    if (!phoneNumber || !phoneNumber.trim()) {
      return res.status(400).json({ success: false, message: 'Phone number is required' });
    }

    const project = await Project.findOne({ phoneNumber: phoneNumber.trim() });
    if (!project) {
      return res.status(404).json({ success: false, message: 'User not found with this phone number' });
    }

    res.status(200).json({
      success: true,
      data: {
        _id: project._id,
        name: project.name,
        email: project.email,
        phoneNumber: project.phoneNumber,
        place: project.place,
        testsCount: project.tests.length
      }
    });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Server Error', error: error.message });
  }
};

// @desc    Create test — reads live sensor data, calls Python bridge for ML prediction
//          FIX: was saving placeholder zeros; now saves real sensor readings + prediction
// @route   POST /api/projects/create-test
exports.createTestWithAmmonia = async (req, res) => {
  try {
    const { projectId, ammonia } = req.body;

    if (!projectId) {
      return res.status(400).json({ success: false, message: 'Project ID is required' });
    }
    if (ammonia === undefined || ammonia === null || ammonia === '') {
      return res.status(400).json({ success: false, message: 'Ammonia value is required' });
    }
    const ammoniaNum = Number(ammonia);
    if (Number.isNaN(ammoniaNum)) {
      return res.status(400).json({ success: false, message: 'Ammonia must be a valid number' });
    }

    const project = await Project.findById(projectId);
    if (!project) {
      return res.status(404).json({ success: false, message: 'Project not found' });
    }
    if (project.tests.length >= 10) {
      return res.status(400).json({ success: false, message: 'Maximum 10 tests allowed per project.' });
    }

    // ── Step 1: Get latest sensor snapshot from ESP32 RX ────────────────────
    const snapshot = getLatestSnapshot();
    const waterData = {
      dissolvedOxygen: snapshot ? Number((snapshot.dissolvedOxygen || 0).toFixed(2)) : 0,
      turbidity:       snapshot ? Number((snapshot.turbidity       || 0).toFixed(2)) : 0,
      temperature:     snapshot ? Number((snapshot.temperature     || 0).toFixed(2)) : 0,
      ph:              snapshot ? Number((snapshot.pH              || 0).toFixed(2)) : 0,
      ammonia:         ammoniaNum,
    };

    const testNumber = project.tests.length + 1;
    const projectTitle = `${project.name} - Test ${testNumber}`;

    // ── Step 2: Call Python bridge for ML fish species prediction ────────────
    let testData;
    try {
      const bridgeUrl = process.env.PYTHON_BRIDGE_URL || 'http://python-bridge:8001';
      const prediction = await httpPost(`${bridgeUrl}/predict`, {
        waterData,
        projectTitle,
        testNumber,
      });

      // prediction shape from p1.py: { waterParameters, fishPrediction, stackingData, stockingRatio, ... }
      testData = {
        waterParameters: {
          ph:              waterData.ph,
          dissolvedOxygen: waterData.dissolvedOxygen,
          turbidity:       waterData.turbidity,
          ammonia:         waterData.ammonia,
          temperature:     waterData.temperature,
        },
        fishPrediction: prediction.fishPrediction || {
          predictedSpecies: [],
          removedPredators: [],
          groupedSpecies: { surface: [], middle: [], bottom: [], vegetation: [] },
        },
        stackingData: {
          cultureSystem: (prediction.stackingData || {}).cultureSystem || '',
          priority:      (prediction.stackingData || {}).priority      || '',
          status:        (prediction.stackingData || {}).status        || 'Completed',
          // FIX: p1.py returns stockingRatio at top level; store it inside stackingData
          stockingRatio: prediction.stockingRatio || {},
        },
      };

      console.log(`[bridge] prediction OK for test #${testNumber} — ${projectTitle}`);
    } catch (bridgeErr) {
      // ── Fallback: save pending test if Python bridge is unavailable ──────
      console.error(`[bridge] prediction failed: ${bridgeErr.message} — saving pending test`);
      testData = {
        waterParameters: {
          ph:              waterData.ph,
          dissolvedOxygen: waterData.dissolvedOxygen,
          turbidity:       waterData.turbidity,
          ammonia:         waterData.ammonia,
          temperature:     waterData.temperature,
        },
        fishPrediction: {
          predictedSpecies: [],
          removedPredators: [],
          groupedSpecies: { surface: [], middle: [], bottom: [], vegetation: [] },
        },
        stackingData: {
          cultureSystem: '',
          priority:      '',
          status:        'Pending',
          stockingRatio: {},
        },
      };
    }

    project.tests.push(testData);
    await project.save();

    res.status(201).json({ success: true, data: project });
  } catch (error) {
    if (error.name === 'ValidationError') {
      const messages = Object.values(error.errors).map(e => e.message);
      return res.status(400).json({ success: false, message: messages.join(', ') });
    }
    res.status(500).json({ success: false, message: 'Server Error', error: error.message });
  }
};

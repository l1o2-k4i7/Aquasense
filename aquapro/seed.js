const mongoose = require('mongoose');
require('dotenv').config();
const Project = require('./models/Project');
const WaterMonitoringData = require('./models/WaterMonitoringData');

const dummyProjects = [
  {
    name: 'Rajesh Kumar',
    phoneNumber: '9876543210',
    email: 'rajesh.kumar@aquafarm.in',
    place: 'Mangalore, Karnataka',
    tests: [
      {
        waterParameters: { ph: 7.2, dissolvedOxygen: 6.8, turbidity: 22, ammonia: 0.3, temperature: 28 },
        fishPrediction: {
          predictedSpecies: ['Catla', 'Rohu', 'Mrigal', 'Silver Carp', 'Grass Carp'],
          removedPredators: ['Snakehead', 'Murrel'],
          groupedSpecies: {
            surface: ['Catla', 'Silver Carp'],
            middle: ['Rohu', 'Tilapia'],
            bottom: ['Mrigal', 'Common Carp'],
            vegetation: ['Grass Carp']
          }
        },
        stackingData: { cultureSystem: 'Polyculture', priority: 'High', status: 'In Progress', stockingRatio: { Catla: 12, 'Silver Carp': 32, Rohu: 22, Mrigal: 17, 'Common Carp': 17, 'Grass Carp': 8 } }
      },
      {
        waterParameters: { ph: 6.9, dissolvedOxygen: 7.1, turbidity: 18, ammonia: 0.2, temperature: 27 },
        fishPrediction: {
          predictedSpecies: ['Tilapia', 'Pangasius', 'Rohu'],
          removedPredators: ['Piranha'],
          groupedSpecies: {
            surface: ['Catla'],
            middle: ['Rohu', 'Tilapia'],
            bottom: ['Pangasius'],
            vegetation: ['Grass Carp']
          }
        },
        stackingData: { cultureSystem: 'Composite', priority: 'Medium', status: 'Completed', stockingRatio: { Tilapia: 35, Pangasius: 30, Rohu: 20, 'Grass Carp': 15 } }
      }
    ]
  },
  {
    name: 'Priya Sharma',
    phoneNumber: '9123456789',
    email: 'priya.sharma@oceantech.com',
    place: 'Kochi, Kerala',
    tests: [
      {
        waterParameters: { ph: 7.8, dissolvedOxygen: 5.5, turbidity: 30, ammonia: 0.6, temperature: 30 },
        fishPrediction: {
          predictedSpecies: ['Pearl Spot', 'Tilapia', 'Mullet', 'Sea Bass'],
          removedPredators: ['Barracuda', 'Snakehead'],
          groupedSpecies: {
            surface: ['Pearl Spot', 'Mullet'],
            middle: ['Tilapia', 'Sea Bass'],
            bottom: ['Catfish'],
            vegetation: ['Milkfish']
          }
        },
        stackingData: { cultureSystem: 'Integrated', priority: 'High', status: 'In Progress', stockingRatio: { 'Pearl Spot': 30, Tilapia: 25, Mullet: 25, 'Sea Bass': 20 } }
      }
    ]
  },
  {
    name: 'Arun Nair',
    phoneNumber: '8765432109',
    email: 'arun.nair@fisheries.gov',
    place: 'Visakhapatnam, Andhra Pradesh',
    tests: [
      {
        waterParameters: { ph: 7.5, dissolvedOxygen: 6.2, turbidity: 15, ammonia: 0.15, temperature: 26 },
        fishPrediction: {
          predictedSpecies: ['Rohu', 'Catla', 'Mrigal'],
          removedPredators: ['Wallago Attu'],
          groupedSpecies: {
            surface: ['Catla'],
            middle: ['Rohu'],
            bottom: ['Mrigal'],
            vegetation: ['Grass Carp']
          }
        },
        stackingData: { cultureSystem: 'Polyculture', priority: 'Medium', status: 'Completed', stockingRatio: { Catla: 40, Rohu: 30, Mrigal: 20, 'Grass Carp': 10 } }
      },
      {
        waterParameters: { ph: 8.1, dissolvedOxygen: 5.8, turbidity: 28, ammonia: 0.45, temperature: 31 },
        fishPrediction: {
          predictedSpecies: ['Vannamei Shrimp', 'Tilapia'],
          removedPredators: ['Snakehead'],
          groupedSpecies: {
            surface: ['Tilapia'],
            middle: [],
            bottom: ['Vannamei Shrimp'],
            vegetation: []
          }
        },
        stackingData: { cultureSystem: 'Monoculture', priority: 'High', status: 'Pending', stockingRatio: { 'Vannamei Shrimp': 60, Tilapia: 40 } }
      },
      {
        waterParameters: { ph: 7.0, dissolvedOxygen: 7.5, turbidity: 12, ammonia: 0.1, temperature: 25 },
        fishPrediction: {
          predictedSpecies: ['Catla', 'Rohu', 'Silver Carp', 'Grass Carp', 'Common Carp'],
          removedPredators: ['Murrel', 'Snakehead'],
          groupedSpecies: {
            surface: ['Catla', 'Silver Carp'],
            middle: ['Rohu'],
            bottom: ['Common Carp', 'Mrigal'],
            vegetation: ['Grass Carp']
          }
        },
        stackingData: { cultureSystem: 'Composite', priority: 'Low', status: 'Completed', stockingRatio: { Catla: 30, Rohu: 25, 'Silver Carp': 20, 'Common Carp': 15, 'Grass Carp': 10 } }
      }
    ]
  },
  {
    name: 'Meena Devi',
    phoneNumber: '7654321098',
    email: 'meena.devi@aquaworld.in',
    place: 'Bhubaneswar, Odisha',
    tests: [
      {
        waterParameters: { ph: 6.8, dissolvedOxygen: 6.0, turbidity: 20, ammonia: 0.35, temperature: 29 },
        fishPrediction: {
          predictedSpecies: ['Pabda', 'Magur', 'Singhi', 'Rohu'],
          removedPredators: ['Channa Striata'],
          groupedSpecies: {
            surface: ['Rohu'],
            middle: ['Pabda'],
            bottom: ['Magur', 'Singhi'],
            vegetation: []
          }
        },
        stackingData: { cultureSystem: 'Polyculture', priority: 'Medium', status: 'In Progress', stockingRatio: { Pabda: 35, Magur: 30, Singhi: 25, Rohu: 10 } }
      }
    ]
  },
  {
    name: 'Suresh Patel',
    phoneNumber: '6543210987',
    email: 'suresh.patel@greenaquatics.com',
    place: 'Surat, Gujarat',
    tests: [
      {
        waterParameters: { ph: 7.4, dissolvedOxygen: 6.5, turbidity: 25, ammonia: 0.25, temperature: 27 },
        fishPrediction: {
          predictedSpecies: ['Rohu', 'Catla', 'Tilapia', 'Pangasius'],
          removedPredators: ['Snakehead', 'Giant Snakehead'],
          groupedSpecies: {
            surface: ['Catla'],
            middle: ['Rohu', 'Tilapia'],
            bottom: ['Pangasius'],
            vegetation: ['Grass Carp']
          }
        },
        stackingData: { cultureSystem: 'Integrated', priority: 'High', status: 'Completed', stockingRatio: { Catla: 30, Rohu: 25, Tilapia: 25, Pangasius: 20 } }
      },
      {
        waterParameters: { ph: 7.6, dissolvedOxygen: 5.9, turbidity: 32, ammonia: 0.5, temperature: 32 },
        fishPrediction: {
          predictedSpecies: ['Vannamei Shrimp', 'Tiger Prawn'],
          removedPredators: [],
          groupedSpecies: {
            surface: [],
            middle: [],
            bottom: ['Vannamei Shrimp', 'Tiger Prawn'],
            vegetation: []
          }
        },
        stackingData: { cultureSystem: 'Monoculture', priority: 'Medium', status: 'Pending', stockingRatio: { 'Vannamei Shrimp': 55, 'Tiger Prawn': 45 } }
      }
    ]
  }
];

async function seed() {
  try {
    await mongoose.connect(process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/aquaculture');
    console.log('Connected to MongoDB');

    await Project.deleteMany({});
    console.log('Cleared existing projects');

    await WaterMonitoringData.deleteMany({});
    console.log('Cleared existing monitoring data');

    const created = await Project.insertMany(dummyProjects);
    console.log(`Seeded ${created.length} projects with dummy data`);

    created.forEach((p, i) => {
      console.log(`  ${i + 1}. ${p.name} (${p.phoneNumber}) — ${p.tests.length} tests`);
    });

    const now = Date.now();
    const monitoringDummy = [];
    for (let i = 240; i >= 1; i--) {
      const t = new Date(now - i * 60 * 1000);
      const wave = Math.sin(i / 14);
      monitoringDummy.push({
        pH: Number((7.1 + wave * 0.35 + (Math.random() - 0.5) * 0.1).toFixed(2)),
        dissolvedOxygen: Number((6.2 + Math.cos(i / 12) * 0.8 + (Math.random() - 0.5) * 0.2).toFixed(2)),
        turbidity: Number((24 + Math.sin(i / 10) * 6 + Math.random() * 2).toFixed(2)),
        temperature: Number((28 + Math.cos(i / 18) * 1.8 + (Math.random() - 0.5) * 0.3).toFixed(2)),
        ammonia: Number((0.35 + Math.sin(i / 20) * 0.08 + (Math.random() - 0.5) * 0.03).toFixed(3)),
        timestamp: t,
      });
    }

    const insertedMonitoring = await WaterMonitoringData.insertMany(monitoringDummy);
    console.log(`Seeded ${insertedMonitoring.length} monitoring records in water_monitoring_data`);

    process.exit(0);
  } catch (err) {
    console.error('Seed error:', err.message);
    process.exit(1);
  }
}

seed();

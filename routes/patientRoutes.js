// backend/routes/patientRoutes.js
const express = require('express');
const router = express.Router();
const {
  createPatient,
  getMe,
  upsertMe,
  getPatientById,
  getAllPatients,
  updatePatient,
  deletePatient,
} = require('../controllers/patientController');
const { authenticateToken, authorize } = require('../middleware/auth');

// All routes require authentication
router.use(authenticateToken);

// Current user's patient profile
router.get('/me', getMe);

// Patient onboarding / update for the logged-in PATIENT
router.post('/onboarding', authorize('PATIENT'), upsertMe);

// Admin/system create patient profile (optional future usage)
router.post('/', createPatient);

// Get all patients (doctors and admins only)
router.get('/', authorize('DOCTOR', 'ADMIN'), getAllPatients);

// Get patient by ID
router.get('/:id', getPatientById);

// Update patient
router.put('/:id', updatePatient);

// Delete patient (admins only)
router.delete('/:id', authorize('ADMIN'), deletePatient);

module.exports = router;

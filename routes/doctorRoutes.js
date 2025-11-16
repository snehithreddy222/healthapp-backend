// backend/routes/doctorRoutes.js
const express = require('express');
const router = express.Router();
const {
  listDoctors,
  getMyDoctorProfile,
  getMyPatients,
  onboardDoctor,
  createDoctor,
  getDoctorById,
  getAllDoctors,
  updateDoctor,
  deleteDoctor,
} = require('../controllers/doctorController');
const { authenticateToken, authorize } = require('../middleware/auth');

/**
 * Public doctor endpoints
 * - Simple list for dropdowns: GET /api/doctors
 * - Paginated/search listing:  GET /api/doctors/paginated
 */
router.get('/', listDoctors);
router.get('/paginated', getAllDoctors);

// Everything below here requires a logged-in user
router.use(authenticateToken);

// Logged-in doctor: self data
router.get('/me', authorize('DOCTOR'), getMyDoctorProfile);
router.get('/my-patients', authorize('DOCTOR'), getMyPatients);
router.post('/onboard', authorize('DOCTOR'), onboardDoctor);

/**
 * Admin/secured endpoints
 * Note: define /:id AFTER /me/onboard so they do not conflict.
 */

// Single doctor by id (lock this down to ADMIN for now)
router.get('/:id', authorize('ADMIN'), getDoctorById);

// Create doctor profile (admins only)
router.post('/', authorize('ADMIN'), createDoctor);

// Update doctor profile (admins only)
router.put('/:id', authorize('ADMIN'), updateDoctor);

// Delete doctor (admins only)
router.delete('/:id', authorize('ADMIN'), deleteDoctor);

module.exports = router;

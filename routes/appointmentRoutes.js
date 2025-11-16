// backend/routes/appointmentRoutes.js
const express = require('express');
const router = express.Router();

const {
  createAppointment,
  getMyAppointments,
  getDoctorSchedule,
  getDoctorPatientAppointments,
  getAppointmentById,
  getAllAppointments,
  updateAppointment,
  cancelAppointment,
  deleteAppointment,
} = require('../controllers/appointmentController');

const { authenticateToken, authorize } = require('../middleware/auth');

// All appointment routes require authentication
router.use(authenticateToken);

// Create appointment (patient)
router.post('/', authorize('PATIENT'), createAppointment);

// Patient: list my appointments
router.get('/mine', authorize('PATIENT'), getMyAppointments);

// Doctor: daily schedule for a given date
// GET /api/appointments/doctor/schedule?date=YYYY-MM-DD
router.get('/doctor/schedule', authorize('DOCTOR'), getDoctorSchedule);

// Doctor: all appointments for a particular patient (history)
// GET /api/appointments/doctor/patient/:patientId
router.get(
  '/doctor/patient/:patientId',
  authorize('DOCTOR'),
  getDoctorPatientAppointments
);

// Admin/doctor tools: list with filters
router.get('/', getAllAppointments);

// Get by id
router.get('/:id', getAppointmentById);

// Update
router.put('/:id', updateAppointment);

// Cancel
router.patch('/:id/cancel', cancelAppointment);

// Delete (admins only)
router.delete('/:id', authorize('ADMIN'), deleteAppointment);

module.exports = router;

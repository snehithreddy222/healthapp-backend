// backend/controllers/testResultsController.js
const { PrismaClient } = require("@prisma/client");
const prisma = new PrismaClient();

/*
 * Small helper to clamp pagination limits
 */
function safeLimit(v, def = 20, max = 100) {
  const n = Number(v ?? def);
  return Number.isFinite(n) ? Math.min(Math.max(1, n), max) : def;
}

/*
 * Look up current patient/doctor rows by auth user id
 */
async function findPatientByUserId(userId) {
  if (!userId) return null;
  return prisma.patient.findUnique({ where: { userId } });
}

async function findDoctorByUserId(userId) {
  if (!userId) return null;
  return prisma.doctor.findUnique({ where: { userId } });
}

/*
 * Normalize a lab result row for API responses
 */
function toResultDto(row) {
  if (!row) return null;

  const date = row.takenAt || row.createdAt;

  return {
    id: row.id,
    name: row.name,
    status: row.status,
    // unified date field used by both patient and doctor UIs
    date,
    takenAt: row.takenAt,
    doctor: row.doctor
      ? {
          firstName: row.doctor.firstName,
          lastName: row.doctor.lastName,
          specialization: row.doctor.specialization,
        }
      : null,
    patient: row.patient
      ? {
          id: row.patient.id,
          firstName: row.patient.firstName,
          lastName: row.patient.lastName,
        }
      : null,
    attachmentAvailable: !!row.attachmentUrl,
  };
}

/*
 * GET /api/test-results
 * Patients: their own results
 * Doctors: results they are assigned to (by doctorId)
 *
 * Query: cursor (id), limit, q, patientId? (optional filter for doctors)
 */
exports.list = async (req, res) => {
  const userId = req.user.userId;
  const role = req.user.role;
  const { cursor, q, patientId } = req.query;
  const limit = safeLimit(req.query.limit, 20, 50);

  try {
    let where = {};
    let include = {};

    if (role === "PATIENT") {
      const patient = await findPatientByUserId(userId);
      if (!patient) {
        return res
          .status(403)
          .json({ success: false, message: "Not a patient" });
      }

      where = {
        patientId: patient.id,
        ...(q
          ? {
              name: { contains: q, mode: "insensitive" },
            }
          : {}),
      };

      include = {
        doctor: {
          select: {
            firstName: true,
            lastName: true,
            specialization: true,
          },
        },
      };
    } else if (role === "DOCTOR") {
      const doctor = await findDoctorByUserId(userId);
      if (!doctor) {
        return res
          .status(403)
          .json({ success: false, message: "Not a doctor" });
      }

      where = {
        doctorId: doctor.id,
        ...(patientId ? { patientId: patientId } : {}),
        ...(q
          ? {
              name: { contains: q, mode: "insensitive" },
            }
          : {}),
      };

      include = {
        patient: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
          },
        },
      };
    } else {
      return res.status(403).json({
        success: false,
        message: "This role is not allowed to view test results",
      });
    }

    const rows = await prisma.labResult.findMany({
      where,
      orderBy: [{ takenAt: "desc" }, { createdAt: "desc" }],
      take: limit,
      ...(cursor ? { skip: 1, cursor: { id: cursor } } : {}),
      include,
    });

    const data = rows.map(toResultDto);
    const nextCursor = rows.length === limit ? rows[rows.length - 1].id : null;

    res.json({ success: true, data: { items: data }, nextCursor });
  } catch (err) {
    console.error("testResults.list error", err);
    res
      .status(500)
      .json({ success: false, message: "Failed to load test results" });
  }
};

/*
 * GET /api/test-results/:id
 * Patients: can see their own
 * Doctors: can see results for their patients (doctorId match)
 */
exports.getOne = async (req, res) => {
  const userId = req.user.userId;
  const role = req.user.role;
  const { id } = req.params;

  try {
    const include = {
      doctor: {
        select: {
          firstName: true,
          lastName: true,
          specialization: true,
        },
      },
      patient: {
        select: {
          id: true,
          firstName: true,
          lastName: true,
        },
      },
    };

    let where;

    if (role === "PATIENT") {
      const patient = await findPatientByUserId(userId);
      if (!patient) {
        return res
          .status(403)
          .json({ success: false, message: "Not a patient" });
      }
      where = { id, patientId: patient.id };
    } else if (role === "DOCTOR") {
      const doctor = await findDoctorByUserId(userId);
      if (!doctor) {
        return res
          .status(403)
          .json({ success: false, message: "Not a doctor" });
      }
      where = { id, doctorId: doctor.id };
    } else {
      return res.status(403).json({
        success: false,
        message: "This role is not allowed to view test results",
      });
    }

    const row = await prisma.labResult.findFirst({ where, include });

    if (!row) {
      return res
        .status(404)
        .json({ success: false, message: "Not found" });
    }

    const dto = toResultDto(row);

    res.json({
      success: true,
      data: {
        ...dto,
        attachmentUrl: row.attachmentUrl || null,
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
      },
    });
  } catch (err) {
    console.error("testResults.getOne error", err);
    res
      .status(500)
      .json({ success: false, message: "Failed to load test result" });
  }
};

/*
 * GET /api/test-results/:id/download
 * Patients: can download their own
 * Doctors: can download results they are assigned to
 */
exports.download = async (req, res) => {
  const userId = req.user.userId;
  const role = req.user.role;
  const { id } = req.params;

  try {
    let where;

    if (role === "PATIENT") {
      const patient = await findPatientByUserId(userId);
      if (!patient) {
        return res
          .status(403)
          .json({ success: false, message: "Not a patient" });
      }
      where = { id, patientId: patient.id };
    } else if (role === "DOCTOR") {
      const doctor = await findDoctorByUserId(userId);
      if (!doctor) {
        return res
          .status(403)
          .json({ success: false, message: "Not a doctor" });
      }
      where = { id, doctorId: doctor.id };
    } else {
      return res.status(403).json({
        success: false,
        message: "This role is not allowed to download test results",
      });
    }

    const row = await prisma.labResult.findFirst({
      where,
      select: { attachmentUrl: true },
    });

    if (!row) {
      return res
        .status(404)
        .json({ success: false, message: "Not found" });
    }

    if (!row.attachmentUrl) {
      return res.status(404).json({
        success: false,
        message: "No attachment for this result",
      });
    }

    // For now: redirect to the attachment URL. Later you can stream the file.
    res.redirect(row.attachmentUrl);
  } catch (err) {
    console.error("testResults.download error", err);
    res.status(500).json({
      success: false,
      message: "Failed to download attachment",
    });
  }
};

import { Router } from "express";
import {
  getTelemetry,
  getEvents,
  getStatus,
  getStatusHistory,
  sendCommand,
  broadcastCommand,
  fileTransfer,
  getCommandStatus,
  getCommandLogs,
  getAllDevices,
  getUnassignedDevices,
  assignDevice,
  unassignDevice,
} from "../controllers/deviceController.js";
import { getDeviceReport } from "../controllers/deviceReportController.js";
import { verifyUser, requireRole } from "../middlewares/authMiddleware.js";

const router = Router();

// All routes require authentication
router.use(verifyUser);

// Device list
router.get("/", getAllDevices);

// Onboard, assign & unassign (before /:id routes)
router.get("/onboard", getUnassignedDevices);
router.post("/assign", assignDevice);
router.post("/unassign", unassignDevice);

// Broadcast to every switch (SUPERADMIN only): switch/all/request reaches switches of all
// organizations, so an ADMIN must use the per-device command route instead.
router.post("/broadcast", requireRole("SUPERADMIN"), broadcastCommand);

// Per-device routes
router.get("/:id/telemetry", getTelemetry);
router.get("/:id/events", getEvents);
router.get("/:id/status", getStatus);
router.get("/:id/status-history", getStatusHistory);
router.post("/:id/command", requireRole("SUPERADMIN", "ADMIN"), sendCommand);
router.post("/:id/file-transfer", requireRole("SUPERADMIN", "ADMIN"), fileTransfer);
router.get("/:id/command/:requestId", getCommandStatus);
router.get("/:id/command-logs", getCommandLogs);

// Device Details → Report tab (see deviceReportController.ts)
router.get("/:id/report", getDeviceReport);

export default router;




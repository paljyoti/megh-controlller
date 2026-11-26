import { Router } from "express";
import {
  listMyDevices,
  getMapDevices,
  setDeviceLocation,
  clearDeviceLocation,
} from "../controllers/deviceLocationController.js";
import { verifyUser, requireRole } from "../middlewares/authMiddleware.js";

const router = Router();

// All routes require authentication; role/org scoping is enforced in the controller.
router.use(verifyUser);

router.get("/list", listMyDevices);
router.get("/map", getMapDevices);
router.put("/:id", requireRole("SUPERADMIN", "ADMIN"), setDeviceLocation);
router.delete("/:id", requireRole("SUPERADMIN", "ADMIN"), clearDeviceLocation);

export default router;

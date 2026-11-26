import { Router } from "express";
import { getMonitorSection } from "../controllers/monitorController.js";
import { verifyUser } from "../middlewares/authMiddleware.js";

const router = Router({ mergeParams: true });

router.use(verifyUser);

// Read-only: no role restriction beyond the per-device access check in the controller.
router.get("/:section", getMonitorSection);

export default router;

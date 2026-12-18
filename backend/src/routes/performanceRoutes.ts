import { Router } from "express";
import { getPerformanceHistory } from "../controllers/performanceController.js";
import { verifyUser } from "../middlewares/authMiddleware.js";

const router = Router({ mergeParams: true });

router.use(verifyUser);

// Read-only: access is checked per device inside the controller.
router.get("/", getPerformanceHistory);

export default router;

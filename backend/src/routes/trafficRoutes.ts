import { Router } from "express";
import { getTraffic } from "../controllers/trafficController.js";
import { verifyUser } from "../middlewares/authMiddleware.js";

const router = Router({ mergeParams: true });

router.use(verifyUser);

// Read-only: access is checked per device inside the controller.
router.get("/", getTraffic);

export default router;

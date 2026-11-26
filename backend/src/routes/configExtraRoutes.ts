import { Router } from "express";
import { getConfigExtraSection, runConfigExtraAction } from "../controllers/configExtraController.js";
import { verifyUser, requireRole } from "../middlewares/authMiddleware.js";

const router = Router({ mergeParams: true });

router.use(verifyUser);

router.get("/:section", getConfigExtraSection);
router.post("/:feature/:action", requireRole("SUPERADMIN", "ADMIN"), runConfigExtraAction);

export default router;

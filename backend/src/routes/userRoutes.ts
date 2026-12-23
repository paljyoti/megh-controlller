import { Router } from "express";
import { login, register, logout, getAllUser } from "../controllers/UserController.js";
import { getUsersPaginated } from "../controllers/paginatedListController.js";
import { getLoginHistory } from "../controllers/loginHistoryController.js";
import { updateUser, deleteUser } from "../controllers/manageController.js";
import { verifyUser, requireRole } from "../middlewares/authMiddleware.js";
const router = Router();

router.route("/login").post(login);
router.route("/register").post(verifyUser, requireRole("ADMIN", "SUPERADMIN"), register);
router.route("/logout").post(verifyUser, logout);
// router.get("/all", getAllUser);
router.get("/all", verifyUser, getAllUser);
router.get("/paginated", verifyUser, getUsersPaginated);
router.get("/login-history", verifyUser, requireRole("SUPERADMIN", "ADMIN"), getLoginHistory);
router.patch("/:userId", verifyUser, requireRole("ADMIN", "SUPERADMIN"), updateUser);
router.delete("/:userId", verifyUser, requireRole("ADMIN", "SUPERADMIN"), deleteUser);

export default router;

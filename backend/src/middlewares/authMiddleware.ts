import jwt from "jsonwebtoken";
import type { Response, NextFunction } from "express";
import ApiError from "../utils/ApiError.js";
import prisma from "../db/client.js";
import { asyncHandlers } from "../utils/asyncHandler.js";
import type { newReq } from "../schema/types.js";
export const verifyUser = asyncHandlers(
  async (req: newReq, res: Response, next: NextFunction) => {
    const token =
      req.cookies?.accessToken ||
      req.header("Authorization")?.replace("Bearer ", "");
    if (!token) {
      throw new ApiError(401, "unauthorized request");
    }
    let decoded_token: string | jwt.JwtPayload;
    try {
      decoded_token = jwt.verify(token, process.env.ACCESS_TOKEN_SECRET as string);
    } catch {
      // Expired, malformed or badly signed token: always 401, never the raw jwt error.
      throw new ApiError(401, "Invalid or expired token");
    }

    if (
      !decoded_token ||
      typeof decoded_token !== "object" ||
      !("id" in decoded_token)
    ) {
      throw new ApiError(401, "Invalid or expired token");
    }

    const user = await prisma.user.findFirst({
      where: {
        id: (decoded_token as { id: string }).id,
      },
      select: {
        id: true,
        name: true,
        email: true,
        orgs: true,
        dept: true,
        role: true,
        createdAt: true,
        updateAt: true,
      },
    });

    if (!user) {
      throw new ApiError(401, "Invalid or expired token");
    }

    req.user = user;
    next();
  }
);

export const requireRole = (...roles: string[]) =>
  asyncHandlers(async (req: newReq, res: Response, next: NextFunction) => {
    if (!req.user) throw new ApiError(401, "unauthorized request");
    if (!roles.includes(req.user.role))
      throw new ApiError(403, "Forbidden: insufficient role");
    next();
  });

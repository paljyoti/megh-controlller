import type { Response, Request } from "express";
import client from "../db/client.js";
import { asyncHandlers } from "../utils/asyncHandler.js";
import ApiError from "../utils/ApiError.js";
import bcrypt from "bcrypt";
import { ApiResponse } from "../utils/ApiResponse.js";
import jwt, { type JwtPayload } from "jsonwebtoken";
import type { User, UserInterface } from "../schema/userSchema.js";
import { recordLoginEvent } from "../services/loginEvent.js";

import type { newReq } from "../schema/types.js";
const options = {
  httpOnly: true,
  secure: true,
};

const generateAccessToken = async (user: UserInterface) => {
  return jwt.sign(
    {
      id: user.id,
      name: user.name,
      email: user.email,
      depts: user.dept,
      orgs: user.orgs,
      role: user.role,
    } as JwtPayload,
    process.env.ACCESS_TOKEN_SECRET as string,
    {
      expiresIn: "48h",
    }
  );
};

const generateRefreshToken = async (user: UserInterface) => {
  return jwt.sign(
    {
      id: user.id,
      name: user.name,
      email: user.email,
      dept: user.dept,
      orgs: user.orgs,
    } as JwtPayload,
    process.env.REFRESH_TOKEN_SECRET as string,
    {
      expiresIn: "48h",
    }
  );
};
export const login = asyncHandlers(async (req: Request, res: Response) => {
  const { email, password } = req.body;
  if (!email || !password) {
    throw new ApiError(400, "email and password is required");
  }

  const existingUser = await client.user.findFirst({
    where: {
      email: email,
    },
    select: {
      id: true,
      name: true,
      email: true,
      role: true,
      password: true,
      orgs: true, // Ensure orgs is selected
      dept: true, // Ensure dept is selected
      updateAt: true,
      createdAt: true,
    },
  });

  if (!existingUser) {
    void recordLoginEvent(req, "FAILED", null);
    throw new ApiError(404, "user doesn't exits!!");
  }

  const correctPassword = await bcrypt.compare(password, existingUser.password);

  if (!correctPassword) {
    void recordLoginEvent(req, "FAILED", existingUser);
    throw new ApiError(501, "password is wrong");
  }

  const accessToken = await generateAccessToken(existingUser);
  const refreshToken = await generateRefreshToken(existingUser);

  if (!accessToken || !refreshToken) {
    throw new ApiError(502, "couldn't generate tokens");
  }

  const updatedUser = await client.user.update({
    where: {
      id: existingUser.id,
    },
    data: {
      refreshToken: refreshToken,
    },
    select: {
      name: true,
      dept: true,
      orgs: true,
      email: true,
      role: true,
      refreshToken: true,
    },
  });

  void recordLoginEvent(req, "SUCCESSFUL", existingUser);
  return res
    .status(200)
    .cookie("accessToken", accessToken, options)
    .cookie("refreshToken", refreshToken, options)
    .json(new ApiResponse(200, { updatedUser, accessToken }, "login successful"));
});

export const register = asyncHandlers(async (req: newReq, res: Response) => {
  const { name, email, password, deptId, orgsId, role } = req.body;
  if (!email || !password || !name) {
    throw new ApiError(400, "email, password and organisation is required");
  }
  if (!role || role == "USER") {
    if (!deptId && !orgsId) {
      throw new ApiError(401, "orgs and dept required for user");
    }
  }
  if (role == "ADMIN" && !orgsId) {
    throw new ApiError(401, "orgs is required for admin");
  }
  if (role === "SUPERADMIN" && req.user?.role !== "SUPERADMIN") {
    throw new ApiError(403, "only a super admin can create another super admin");
  }
  // An admin works inside their own organization only, and only creates plain users. The
  // organization is taken from the authenticated admin below, never from the request.
  if (req.user?.role === "ADMIN") {
    const ownOrgId = req.user.orgs?.id;
    if (!ownOrgId) throw new ApiError(403, "admin is not attached to an organization");
    if (role && role !== "USER") throw new ApiError(403, "an admin can only create users");
    if (orgsId && orgsId !== ownOrgId)
      throw new ApiError(403, "an admin can only create users in their own organization");
    if (deptId) {
      const dept = await client.department.findUnique({ where: { id: deptId } });
      if (!dept || dept.organizationId !== ownOrgId)
        throw new ApiError(403, "department does not belong to your organization");
    }
  }

  const existingUser = await client.user.findFirst({
    where: {
      email: email,
    },
  });

  if (existingUser) {
    throw new ApiError(500, "user already exits!!");
  }
  const hashPassword = await bcrypt.hash(password, 10);
  const newUser = await client.user.create({
    data: {
      name: name,
      email: email,
      password: hashPassword,
      role: role,
      departmentId: deptId,
      organizationId: req.user?.role === "ADMIN" ? req.user.orgs?.id : orgsId,
      refreshToken: "",
    },
    select: {
      name: true,
      email: true,
      role: true,
      dept: true,
      orgs: true,
    },
  });
  if (!newUser) {
    throw new ApiError(500, "error in user creation");
  }     

  return res
    .status(200)
    .json(new ApiResponse(200, { newUser }, "user successfully created!!"));
});

export const logout = async (req: newReq, res: Response) => {
  if (!req.user) {
    throw new ApiError(404, "user is not verified");
  }
  const id = req.user.id;

  await client.user.update({
    where: {
      id: id,
    },
    data: {
      refreshToken: "",
    },
  });

  return res.status(200).json(new ApiResponse(200, {}, "successfully logout"));
};
                
export const getAllUser = asyncHandlers(async (req: newReq, res: Response) => {
  if (!req.user) throw new ApiError(401, "unauthorized request");

  let where = {};
  if (req.user.role === "ADMIN") {
    // Prisma ignores an undefined filter, which would list every user: fail closed instead.
    const orgId = req.user.orgs?.id;
    if (!orgId) throw new ApiError(403, "Admin is not assigned to an organization");
    where = { organizationId: orgId };
  } else if (req.user.role === "USER") {
    throw new ApiError(403, "Users cannot view user list");
  } else if (req.user.role !== "SUPERADMIN") {
    // Only SUPERADMIN may list every user; an unknown or unsupported role fails closed.
    throw new ApiError(403, "Not allowed to view user list");
  }

  const users = await client.user.findMany({
    where,
    select: {
      id: true,
      name: true,
      email: true,
      role: true,
      orgs: { select: { id: true, name: true } },
      dept: { select: { id: true, name: true } },
      createdAt: true,
    },
    orderBy: { createdAt: "desc" },
  });

  return res.status(200).json(new ApiResponse(200, { users }, "Users fetched"));
});

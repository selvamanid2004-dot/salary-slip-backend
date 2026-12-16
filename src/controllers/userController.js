/**
 * @file userController.js
 * @description Super Admin controller for creating and managing login users,
 * passwords, account active status, and module/action permissions.
 */

const UserModel = require('../models/User');
const sessionService = require('../services/sessionService');
const { APP_MODULES, PERMISSION_ACTIONS } = require('../utils/permissions');
const logger = require('../utils/logger');

class UserController {
  static async list(req, res, next) {
    try {
      const users = await UserModel.getAll();
      res.json({
        success: true,
        count: users.length,
        modules: APP_MODULES,
        actions: PERMISSION_ACTIONS,
        data: users
      });
    } catch (err) {
      logger.error(`[UserController] List error: ${err.message}`);
      next(err);
    }
  }

  static async getModules(req, res) {
    res.json({
      success: true,
      data: {
        modules: APP_MODULES,
        actions: PERMISSION_ACTIONS
      }
    });
  }

  static async getById(req, res, next) {
    try {
      const user = await UserModel.getById(req.params.id);
      if (!user) {
        return res.status(404).json({ success: false, message: 'User not found.' });
      }
      res.json({ success: true, data: user });
    } catch (err) {
      logger.error(`[UserController] GetById error: ${err.message}`);
      next(err);
    }
  }

  static async create(req, res, next) {
    try {
      const created = await UserModel.create(req.body);
      logger.info(`[UserController] Super Admin '${req.user?.username}' created user '${created.username}' (${created.role}).`);
      res.status(201).json({
        success: true,
        message: `User account "${created.username}" created successfully.`,
        data: created
      });
    } catch (err) {
      logger.error(`[UserController] Create error: ${err.message}`);
      next(err);
    }
  }

  static async update(req, res, next) {
    try {
      const updated = await UserModel.update(req.params.id, req.body, req.user?.id);
      if (!updated) {
        return res.status(404).json({ success: false, message: 'User not found.' });
      }

      if (!updated.is_active) {
        await sessionService.invalidateSession(updated.username, null, 'Account disabled by Super Admin').catch(() => {});
      }

      logger.info(`[UserController] Super Admin '${req.user?.username}' updated user '${updated.username}'.`);
      res.json({
        success: true,
        message: `User "${updated.username}" updated successfully.`,
        data: updated
      });
    } catch (err) {
      logger.error(`[UserController] Update error: ${err.message}`);
      next(err);
    }
  }

  static async remove(req, res, next) {
    try {
      const target = await UserModel.getById(req.params.id);
      if (!target) {
        return res.status(404).json({ success: false, message: 'User not found.' });
      }
      await UserModel.remove(req.params.id, req.user?.id);
      await sessionService.invalidateSession(target.username, null, 'Account deleted by Super Admin').catch(() => {});
      logger.info(`[UserController] Super Admin '${req.user?.username}' deleted user '${target.username}'.`);
      res.json({
        success: true,
        message: `User "${target.username}" deleted successfully.`
      });
    } catch (err) {
      logger.error(`[UserController] Delete error: ${err.message}`);
      next(err);
    }
  }
}

module.exports = UserController;

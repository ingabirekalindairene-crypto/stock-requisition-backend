const { Request, User, Payment, Notification } = require('../models');
const { Op } = require('sequelize');
const { createNotification } = require('../middleware/notifications');

// @desc    Get all requests
// @route   GET /api/requests
const getAllRequests = async (req, res) => {
  try {
    const { status, department, priority, dateFrom, dateTo, search, page = 1, limit = 20 } = req.query;
    const where = {};

    // Employees can only see their own requests
    if (req.user.role === 'employee') {
      where.requestedById = req.user.id;
    }

    if (status) where.status = status;
    if (department) where.department = department;
    if (priority) where.priority = priority;

    if (dateFrom || dateTo) {
      where.createdAt = {};
      if (dateFrom) where.createdAt[Op.gte] = new Date(dateFrom);
      if (dateTo) where.createdAt[Op.lte] = new Date(dateTo);
    }

    if (search) {
      where[Op.or] = [
        { itemName: { [Op.like]: `%${search}%` } },
        { requestNumber: { [Op.like]: `%${search}%` } },
        { description: { [Op.like]: `%${search}%` } },
      ];
    }

    const offset = (page - 1) * limit;
    const { count, rows: requests } = await Request.findAndCountAll({
      where,
      include: [
        { model: User, as: 'requestedBy', attributes: ['id', 'firstName', 'lastName', 'email', 'department'] },
        { model: User, as: 'approvedBy', attributes: ['id', 'firstName', 'lastName'] },
        { model: Payment, as: 'payment' },
      ],
      limit: parseInt(limit),
      offset,
      order: [['createdAt', 'DESC']],
    });

    res.json({
      success: true,
      data: requests,
      pagination: { total: count, page: parseInt(page), limit: parseInt(limit), pages: Math.ceil(count / limit) },
    });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Server error', error: error.message });
  }
};

// @desc    Get single request
// @route   GET /api/requests/:id
const getRequest = async (req, res) => {
  try {
    const request = await Request.findByPk(req.params.id, {
      include: [
        { model: User, as: 'requestedBy', attributes: ['id', 'firstName', 'lastName', 'email', 'department'] },
        { model: User, as: 'approvedBy', attributes: ['id', 'firstName', 'lastName'] },
        { model: Payment, as: 'payment', include: [{ model: User, as: 'processedBy', attributes: ['id', 'firstName', 'lastName'] }] },
      ],
    });

    if (!request) return res.status(404).json({ success: false, message: 'Request not found' });

    // Employees can only see their own requests
    if (req.user.role === 'employee' && request.requestedById !== req.user.id) {
      return res.status(403).json({ success: false, message: 'Not authorized' });
    }

    res.json({ success: true, data: request });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Server error', error: error.message });
  }
};

// @desc    Create request
// @route   POST /api/requests
const createRequest = async (req, res) => {
  try {
    const { itemName, quantity, description, priority, department, estimatedCost } = req.body;

    const request = await Request.create({
      itemName,
      quantity,
      description,
      priority: priority || 'medium',
      department: department || req.user.department,
      estimatedCost,
      requestedById: req.user.id,
    });

    const fullRequest = await Request.findByPk(request.id, {
      include: [{ model: User, as: 'requestedBy', attributes: ['id', 'firstName', 'lastName', 'email', 'department'] }],
    });

    // Notify accountants and admins
    const accountants = await User.findAll({ where: { role: ['accountant', 'admin'], isActive: true } });
    for (const accountant of accountants) {
      await createNotification(req.io, {
        userId: accountant.id,
        title: 'New Stock Request Submitted',
        message: `${req.user.firstName} ${req.user.lastName} submitted a request for ${itemName} (Qty: ${quantity})`,
        type: 'request_submitted',
        relatedRequestId: request.id,
      });
    }

    res.status(201).json({ success: true, message: 'Request submitted successfully', data: fullRequest });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Server error', error: error.message });
  }
};

// @desc    Update request status
// @route   PUT /api/requests/:id/status
const updateRequestStatus = async (req, res) => {
  try {
    const { status, rejectionReason, notes, estimatedCost, actualCost } = req.body;
    const request = await Request.findByPk(req.params.id, {
      include: [{ model: User, as: 'requestedBy', attributes: ['id', 'firstName', 'lastName', 'email'] }],
    });

    if (!request) return res.status(404).json({ success: false, message: 'Request not found' });

    // Validate status transitions
    const validTransitions = {
      pending: ['approved', 'rejected'],
      approved: ['purchased', 'rejected'],
      purchased: ['paid'],
      paid: ['completed'],
    };

    const allowedNext = validTransitions[request.status];
    if (!allowedNext || !allowedNext.includes(status)) {
      return res.status(400).json({
        success: false,
        message: `Cannot transition from '${request.status}' to '${status}'`,
      });
    }

    // Role-based restrictions
    if (['approved', 'rejected'].includes(status) && !['admin', 'accountant'].includes(req.user.role)) {
      return res.status(403).json({ success: false, message: 'Not authorized to approve/reject requests' });
    }

    request.status = status;
    if (status === 'approved') {
      request.approvedById = req.user.id;
      request.approvedAt = new Date();
    }
    if (status === 'purchased') request.purchasedAt = new Date();
    if (status === 'paid') request.paidAt = new Date();
    if (status === 'completed') request.completedAt = new Date();
    if (rejectionReason) request.rejectionReason = rejectionReason;
    if (notes) request.notes = notes;
    if (estimatedCost) request.estimatedCost = estimatedCost;
    if (actualCost) request.actualCost = actualCost;

    await request.save();

    // Notify the requester
    const notifMessages = {
      approved: { title: 'Request Approved', message: `Your request for ${request.itemName} has been approved.`, type: 'request_approved' },
      rejected: { title: 'Request Rejected', message: `Your request for ${request.itemName} was rejected. Reason: ${rejectionReason || 'N/A'}`, type: 'request_rejected' },
      purchased: { title: 'Item Purchased', message: `Your requested item ${request.itemName} has been purchased.`, type: 'status_changed' },
      paid: { title: 'Payment Processed', message: `Payment for your request ${request.itemName} has been processed.`, type: 'payment_uploaded' },
      completed: { title: 'Request Completed', message: `Your request for ${request.itemName} has been completed.`, type: 'status_changed' },
    };

    if (notifMessages[status] && request.requestedBy) {
      await createNotification(req.io, {
        userId: request.requestedById,
        ...notifMessages[status],
        relatedRequestId: request.id,
      });
    }

    res.json({ success: true, message: `Request status updated to ${status}`, data: request });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Server error', error: error.message });
  }
};

// @desc    Update request (employee can edit pending requests)
// @route   PUT /api/requests/:id
const updateRequest = async (req, res) => {
  try {
    const request = await Request.findByPk(req.params.id);
    if (!request) return res.status(404).json({ success: false, message: 'Request not found' });

    if (req.user.role === 'employee') {
      if (request.requestedById !== req.user.id) {
        return res.status(403).json({ success: false, message: 'Not authorized' });
      }
      if (request.status !== 'pending') {
        return res.status(400).json({ success: false, message: 'Can only edit pending requests' });
      }
    }

    const { itemName, quantity, description, priority, department, estimatedCost } = req.body;
    if (itemName) request.itemName = itemName;
    if (quantity) request.quantity = quantity;
    if (description !== undefined) request.description = description;
    if (priority) request.priority = priority;
    if (department) request.department = department;
    if (estimatedCost !== undefined) request.estimatedCost = estimatedCost;

    await request.save();
    res.json({ success: true, message: 'Request updated successfully', data: request });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Server error', error: error.message });
  }
};

// @desc    Delete request (employee can delete pending, admin can delete any)
// @route   DELETE /api/requests/:id
const deleteRequest = async (req, res) => {
  try {
    const request = await Request.findByPk(req.params.id);
    if (!request) return res.status(404).json({ success: false, message: 'Request not found' });

    if (req.user.role === 'employee') {
      if (request.requestedById !== req.user.id || request.status !== 'pending') {
        return res.status(403).json({ success: false, message: 'Not authorized to delete this request' });
      }
    }

    await request.destroy();
    res.json({ success: true, message: 'Request deleted successfully' });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Server error', error: error.message });
  }
};

// @desc    Get reports
// @route   GET /api/requests/reports
const getReports = async (req, res) => {
  try {
    const { sequelize } = require('../models');
    const { type, department, dateFrom, dateTo } = req.query;
    const where = {};

    if (department) where.department = department;
    if (dateFrom || dateTo) {
      where.createdAt = {};
      if (dateFrom) where.createdAt[Op.gte] = new Date(dateFrom);
      if (dateTo) where.createdAt[Op.lte] = new Date(dateTo);
    }

    const [byStatus, byDepartment, byPriority, totalCost, recentRequests] = await Promise.all([
      Request.findAll({
        where,
        attributes: ['status', [sequelize.fn('COUNT', sequelize.col('id')), 'count']],
        group: ['status'],
        raw: true,
      }),
      Request.findAll({
        where,
        attributes: ['department', [sequelize.fn('COUNT', sequelize.col('id')), 'count']],
        group: ['department'],
        raw: true,
      }),
      Request.findAll({
        where,
        attributes: ['priority', [sequelize.fn('COUNT', sequelize.col('id')), 'count']],
        group: ['priority'],
        raw: true,
      }),
      Request.findAll({
        where,
        attributes: [
          [sequelize.fn('SUM', sequelize.col('actualCost')), 'totalActual'],
          [sequelize.fn('SUM', sequelize.col('estimatedCost')), 'totalEstimated'],
          [sequelize.fn('COUNT', sequelize.col('id')), 'totalRequests'],
        ],
        raw: true,
      }),
      Request.findAll({
        where,
        include: [{ model: User, as: 'requestedBy', attributes: ['firstName', 'lastName', 'department'] }],
        order: [['createdAt', 'DESC']],
        limit: 50,
      }),
    ]);

    res.json({
      success: true,
      data: { byStatus, byDepartment, byPriority, totals: totalCost[0], recentRequests },
    });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Server error', error: error.message });
  }
};

module.exports = { getAllRequests, getRequest, createRequest, updateRequestStatus, updateRequest, deleteRequest, getReports };

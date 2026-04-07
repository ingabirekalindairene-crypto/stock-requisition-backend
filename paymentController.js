const { Payment, Request, User } = require('../models');
const { createNotification } = require('../middleware/notifications');
const path = require('path');
const fs = require('fs');

// @desc    Upload payment receipt and create payment record
// @route   POST /api/payments
const createPayment = async (req, res) => {
  try {
    const { requestId, amount, paymentMethod, transactionReference, notes } = req.body;

    const request = await Request.findByPk(requestId, {
      include: [{ model: User, as: 'requestedBy', attributes: ['id', 'firstName', 'lastName'] }],
    });

    if (!request) {
      if (req.file) fs.unlinkSync(req.file.path);
      return res.status(404).json({ success: false, message: 'Request not found' });
    }

    if (request.status !== 'purchased') {
      if (req.file) fs.unlinkSync(req.file.path);
      return res.status(400).json({ success: false, message: 'Request must be in "purchased" status to add payment' });
    }

    // Check if payment already exists
    const existingPayment = await Payment.findOne({ where: { requestId } });
    if (existingPayment) {
      if (req.file) fs.unlinkSync(req.file.path);
      return res.status(400).json({ success: false, message: 'Payment already exists for this request' });
    }

    const payment = await Payment.create({
      requestId,
      processedById: req.user.id,
      amount,
      paymentMethod: paymentMethod || 'bank_transfer',
      receiptPath: req.file ? req.file.filename : null,
      receiptOriginalName: req.file ? req.file.originalname : null,
      transactionReference,
      notes,
    });

    // Update request status to paid
    request.status = 'paid';
    request.paidAt = new Date();
    request.actualCost = amount;
    await request.save();

    // Notify requester
    if (request.requestedBy) {
      await createNotification(req.io, {
        userId: request.requestedById,
        title: 'Payment Receipt Uploaded',
        message: `Payment of ${amount} has been processed for your request: ${request.itemName}`,
        type: 'payment_uploaded',
        relatedRequestId: request.id,
      });
    }

    const fullPayment = await Payment.findByPk(payment.id, {
      include: [
        { model: Request, as: 'request' },
        { model: User, as: 'processedBy', attributes: ['id', 'firstName', 'lastName'] },
      ],
    });

    res.status(201).json({ success: true, message: 'Payment recorded and receipt uploaded', data: fullPayment });
  } catch (error) {
    if (req.file) fs.unlinkSync(req.file.path);
    res.status(500).json({ success: false, message: 'Server error', error: error.message });
  }
};

// @desc    Get all payments
// @route   GET /api/payments
const getAllPayments = async (req, res) => {
  try {
    const { page = 1, limit = 20 } = req.query;
    const offset = (page - 1) * limit;

    const { count, rows: payments } = await Payment.findAndCountAll({
      include: [
        { model: Request, as: 'request', include: [{ model: User, as: 'requestedBy', attributes: ['firstName', 'lastName', 'department'] }] },
        { model: User, as: 'processedBy', attributes: ['id', 'firstName', 'lastName'] },
      ],
      limit: parseInt(limit),
      offset,
      order: [['createdAt', 'DESC']],
    });

    res.json({
      success: true,
      data: payments,
      pagination: { total: count, page: parseInt(page), limit: parseInt(limit), pages: Math.ceil(count / limit) },
    });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Server error', error: error.message });
  }
};

// @desc    Get single payment
// @route   GET /api/payments/:id
const getPayment = async (req, res) => {
  try {
    const payment = await Payment.findByPk(req.params.id, {
      include: [
        { model: Request, as: 'request' },
        { model: User, as: 'processedBy', attributes: ['id', 'firstName', 'lastName'] },
      ],
    });

    if (!payment) return res.status(404).json({ success: false, message: 'Payment not found' });
    res.json({ success: true, data: payment });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Server error', error: error.message });
  }
};

// @desc    Serve receipt file
// @route   GET /api/payments/:id/receipt
const getReceipt = async (req, res) => {
  try {
    const payment = await Payment.findByPk(req.params.id);
    if (!payment || !payment.receiptPath) {
      return res.status(404).json({ success: false, message: 'Receipt not found' });
    }

    const uploadsDir = process.env.UPLOAD_PATH || './uploads';
    const filePath = path.join(uploadsDir, payment.receiptPath);

    if (!fs.existsSync(filePath)) {
      return res.status(404).json({ success: false, message: 'Receipt file not found on server' });
    }

    res.download(filePath, payment.receiptOriginalName || payment.receiptPath);
  } catch (error) {
    res.status(500).json({ success: false, message: 'Server error', error: error.message });
  }
};

module.exports = { createPayment, getAllPayments, getPayment, getReceipt };

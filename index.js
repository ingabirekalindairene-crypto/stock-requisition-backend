const sequelize = require('../config/database');
const User = require('./User');
const Request = require('./Request');
const Payment = require('./Payment');
const Notification = require('./Notification');

// User <-> Request associations
User.hasMany(Request, { foreignKey: 'requestedById', as: 'myRequests' });
Request.belongsTo(User, { foreignKey: 'requestedById', as: 'requestedBy' });

User.hasMany(Request, { foreignKey: 'approvedById', as: 'approvedRequests' });
Request.belongsTo(User, { foreignKey: 'approvedById', as: 'approvedBy' });

// Request <-> Payment associations
Request.hasOne(Payment, { foreignKey: 'requestId', as: 'payment' });
Payment.belongsTo(Request, { foreignKey: 'requestId', as: 'request' });

// User <-> Payment associations
User.hasMany(Payment, { foreignKey: 'processedById', as: 'processedPayments' });
Payment.belongsTo(User, { foreignKey: 'processedById', as: 'processedBy' });

// User <-> Notification associations
User.hasMany(Notification, { foreignKey: 'userId', as: 'notifications' });
Notification.belongsTo(User, { foreignKey: 'userId', as: 'user' });

module.exports = { sequelize, User, Request, Payment, Notification };

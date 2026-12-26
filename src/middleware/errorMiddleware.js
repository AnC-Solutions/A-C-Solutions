const environment = require('../config/environment');
const logger = require('../utils/logger');

const publicMessages = {
  400: 'Invalid request. Please check your input.',
  401: 'Invalid or expired token.',
  403: 'Access denied.',
  404: 'Resource not found.',
  405: 'Method not allowed.',
  409: 'A record with those details already exists.',
  413: 'Request too large.',
  415: 'Unsupported content type.',
  422: 'Invalid request. Please check your input.',
  429: 'Too many requests. Please try again later.',
  503: 'Service temporarily unavailable. Please try again later.'
};

function errorHandler(err, req, res, next) {
  if (res.headersSent) return next(err);

  // Do not log raw request URLs, credentials, database values or stack traces in production.
  const safeMethod = /^[A-Z]{1,10}$/.test(req.method || '') ? req.method : 'REQUEST';
  const safeName = /^[a-zA-Z0-9_]{1,64}$/.test(err.name || '') ? err.name : 'Error';
  let status = err.statusCode || err.status || res.statusCode;
  if (!Number.isInteger(status) || status < 400 || status > 599) status = 500;

  if (err.type === 'entity.too.large') status = 413;
  else if (err.type === 'entity.parse.failed' || err.name === 'ValidationError' || err.name === 'CastError') status = 400;
  else if (err.name === 'VersionError') status = 409;
  else if (err.code === 11000) status = 409;
  else if (err.name === 'JsonWebTokenError' || err.name === 'TokenExpiredError') status = 401;
  else if (err.code === 'ENOENT') status = 404;

  logger.error(`${safeMethod} failed (${status}, ${safeName})`);
  if (!environment.isProduction) logger.debug('Request exception', err.stack);

  // Never disclose exceptions, stack traces, file paths or database fields to clients,
  // even if NODE_ENV was configured incorrectly.
  res.setHeader('Cache-Control', 'no-store');
  return res.status(status).json({
    success: false,
    message: publicMessages[status] || (status >= 500 ? 'Internal Server Error' : 'Request failed.')
  });
}

function notFoundHandler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  return res.status(404).json({ success: false, message: publicMessages[404] });
}

module.exports = { errorHandler, notFoundHandler };

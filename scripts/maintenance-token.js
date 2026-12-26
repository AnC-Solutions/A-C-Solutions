// Store the derived token in the scheduler's secret store; never publish it.
require('dotenv').config();
process.env.NODE_ENV='production';
console.log(require('../src/services/maintenance').maintenanceToken());

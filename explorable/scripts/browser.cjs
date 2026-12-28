exports.launch = async function () {
  const { chromium } = require('playwright');
  return chromium.launch({ executablePath: process.env.XP_CHROME || undefined });
};

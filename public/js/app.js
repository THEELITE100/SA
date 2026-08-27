/**
 * SecureID Authentication System - Frontend Application
 * Handles registration, login, MFA, OTP, sessions, and JWT
 */

(function() {
  'use strict';

  // ==================== STATE ====================
  const state = {
    currentScreen: 'login',
    user: null,
    challengeId: null,
    userId: null,
    registrationData: null,
    jwtToken: null,
    timers: {}
  };

  // ==================== API ====================
  const API = {
    async request(endpoint, options = {}) {
      const url = endpoint.startsWith('http') ? endpoint : endpoint;
      const config = {
        headers: {
          'Content-Type': 'application/json',
          ...options.headers
        },
        credentials: 'same-origin',
        ...options
      };

      if (config.body && typeof config.body === 'object') {
        config.body = JSON.stringify(config.body);
      }

      try {
        const response = await fetch(url, config);
        const data = await response.json().catch(() => ({}));

        if (!response.ok) {
          throw new Error(data.error || `HTTP ${response.status}`);
        }

        return data;
      } catch (error) {
        console.error('API Error:', error);
        throw error;
      }
    },

    register(data) { return this.request('/api/register', { method: 'POST', body: data }); },
    verifyEmailOTP(data) { return this.request('/api/verify-email-otp', { method: 'POST', body: data }); },
    resendEmailOTP(data) { return this.request('/api/send-email-otp', { method: 'POST', body: data }); },
    verifySMSOTP(data) { return this.request('/api/verify-sms-otp', { method: 'POST', body: data }); },
    resendSMSOTP(data) { return this.request('/api/send-sms-otp', { method: 'POST', body: data }); },
    login(data) { return this.request('/api/login', { method: 'POST', body: data }); },
    verifyLoginOTP(data) { return this.request('/api/verify-login-otp', { method: 'POST', body: data }); },
    me() { return this.request('/api/me', { method: 'GET' }); },
    logout() { return this.request('/api/logout', { method: 'POST' }); },
    getToken(data) { return this.request('/api/token', { method: 'POST', body: data }); },
    protected() { 
      return this.request('/api/protected', { 
        method: 'GET',
        headers: { 'Authorization': `Bearer ${state.jwtToken}` }
      }); 
    }
  };

  // ==================== SCREEN MANAGEMENT ====================
  function showScreen(screenName) {
    document.querySelectorAll('.screen').forEach(screen => {
      screen.classList.remove('active');
    });

    const target = document.getElementById(`screen-${screenName}`);
    if (target) {
      target.classList.add('active');
      state.currentScreen = screenName;
      window.scrollTo(0, 0);
    }

    // Update nav
    updateNav();
  }

  function updateNav() {
    const isLoggedIn = !!state.user;
    const dashboardLink = document.getElementById('nav-dashboard');
    const loginLink = document.getElementById('nav-login');
    const registerLink = document.getElementById('nav-register');
    const logoutBtn = document.getElementById('nav-logout');

    if (isLoggedIn) {
      dashboardLink.style.display = 'inline-flex';
      loginLink.style.display = 'none';
      registerLink.style.display = 'none';
      logoutBtn.style.display = 'inline-flex';
    } else {
      dashboardLink.style.display = 'none';
      loginLink.style.display = 'inline-flex';
      registerLink.style.display = 'inline-flex';
      logoutBtn.style.display = 'none';
    }
  }

  // ==================== TOAST NOTIFICATIONS ====================
  function showToast(message, type = 'success') {
    const container = document.getElementById('toast-container');
    const toast = document.createElement('div');
    toast.className = `toast ${type}`;
    toast.textContent = message;
    container.appendChild(toast);

    setTimeout(() => {
      toast.style.opacity = '0';
      toast.style.transform = 'translateX(100%)';
      setTimeout(() => toast.remove(), 300);
    }, 4000);
  }

  // ==================== LOADING ====================
  function setLoading(elementId, loading) {
    const btn = document.getElementById(elementId);
    if (!btn) return;
    const text = btn.querySelector('.btn-text');
    const loader = btn.querySelector('.btn-loader');

    if (loading) {
      btn.disabled = true;
      if (text) text.style.display = 'none';
      if (loader) loader.style.display = 'inline-block';
    } else {
      btn.disabled = false;
      if (text) text.style.display = 'inline';
      if (loader) loader.style.display = 'none';
    }
  }

  // ==================== OTP TIMER ====================
  function startOTPTimer(timerId, displayId, duration = 165) { // 2:45
    clearInterval(state.timers[timerId]);

    let timeLeft = duration;
    const display = document.getElementById(displayId);

    function update() {
      const mins = Math.floor(timeLeft / 60);
      const secs = timeLeft % 60;
      display.textContent = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;

      if (timeLeft <= 0) {
        clearInterval(state.timers[timerId]);
        display.textContent = '00:00';
        display.style.color = 'var(--danger)';
      }
      timeLeft--;
    }

    update();
    state.timers[timerId] = setInterval(update, 1000);
  }

  function startResendTimer(timerId, btnId, duration = 25) {
    clearInterval(state.timers[timerId]);

    let timeLeft = duration;
    const btn = document.getElementById(btnId);
    const display = btn.querySelector('span');

    btn.disabled = true;

    function update() {
      display.textContent = `(${String(timeLeft).padStart(2, '0')})`;

      if (timeLeft <= 0) {
        clearInterval(state.timers[timerId]);
        btn.disabled = false;
        display.textContent = '';
      }
      timeLeft--;
    }

    update();
    state.timers[timerId] = setInterval(update, 1000);
  }

  function clearAllTimers() {
    Object.values(state.timers).forEach(timer => clearInterval(timer));
    state.timers = {};
  }

  // ==================== OTP INPUTS ====================
  function setupOTPInputs(formId) {
    const form = document.getElementById(formId);
    if (!form) return;

    const inputs = form.querySelectorAll('.otp-digit');

    inputs.forEach((input, index) => {
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Backspace' && !input.value && index > 0) {
          inputs[index - 1].focus();
        }
      });

      input.addEventListener('input', (e) => {
        input.value = input.value.replace(/\D/g, '');

        if (input.value && index < inputs.length - 1) {
          inputs[index + 1].focus();
        }

        // Auto-submit when all filled
        const allFilled = Array.from(inputs).every(i => i.value.length === 1);
        if (allFilled) {
          setTimeout(() => form.dispatchEvent(new Event('submit')), 100);
        }
      });

      input.addEventListener('paste', (e) => {
        e.preventDefault();
        const paste = e.clipboardData.getData('text').replace(/\D/g, '').slice(0, 6);
        paste.split('').forEach((char, i) => {
          if (inputs[i]) inputs[i].value = char;
        });
        if (inputs[paste.length - 1]) inputs[paste.length - 1].focus();
      });
    });
  }

  function getOTPValue(formId) {
    const form = document.getElementById(formId);
    const inputs = form.querySelectorAll('.otp-digit');
    return Array.from(inputs).map(i => i.value).join('');
  }

  function clearOTPInputs(formId) {
    const form = document.getElementById(formId);
    const inputs = form.querySelectorAll('.otp-digit');
    inputs.forEach(i => {
      i.value = '';
      i.classList.remove('error');
    });
    inputs[0]?.focus();
  }

  // ==================== PASSWORD VALIDATION ====================
  function validatePassword(password) {
    const checks = {
      length: password.length >= 8,
      upper: /[A-Z]/.test(password),
      number: /[0-9]/.test(password),
      special: /[!@#$%^&*()_+\-=\[\]{};':"\\|,.<>\/?]/.test(password)
    };

    document.getElementById('req-length').classList.toggle('valid', checks.length);
    document.getElementById('req-upper').classList.toggle('valid', checks.upper);
    document.getElementById('req-number').classList.toggle('valid', checks.number);
    document.getElementById('req-special').classList.toggle('valid', checks.special);

    return checks.length && checks.upper && checks.number && checks.special;
  }

  // ==================== REGISTRATION FLOW ====================
  async function handleRegister(e) {
    e.preventDefault();

    const fullName = document.getElementById('reg-fullname').value.trim();
    const email = document.getElementById('reg-email').value.trim();
    const mobile = document.getElementById('reg-mobile').value.trim();
    const password = document.getElementById('reg-password').value;
    const terms = document.getElementById('reg-terms').checked;

    if (!fullName || !email || !mobile || !password) {
      showToast('Please fill in all fields', 'error');
      return;
    }

    if (!validatePassword(password)) {
      showToast('Password does not meet requirements', 'error');
      return;
    }

    if (!terms) {
      showToast('Please agree to the Terms & Conditions', 'error');
      return;
    }

    setLoading('register-btn', true);

    try {
      const data = await API.register({ fullName, email, mobile, password });

      state.userId = data.userId;
      state.challengeId = data.challengeId;
      state.registrationData = { fullName, email, mobile };

      document.getElementById('email-otp-target').textContent = email;

      clearOTPInputs('email-otp-form');
      showScreen('email-otp');
      startOTPTimer('email-otp', 'email-timer', 165);
      startResendTimer('email-resend', 'resend-email-otp', 25);

      showToast('Registration initiated. Check your email for OTP.');

    } catch (error) {
      showToast(error.message, 'error');
    } finally {
      setLoading('register-btn', false);
    }
  }

  async function handleVerifyEmailOTP(e) {
    e.preventDefault();

    const otp = getOTPValue('email-otp-form');

    if (otp.length !== 6) {
      document.getElementById('email-otp-error').textContent = 'Please enter all 6 digits';
      return;
    }

    setLoading('email-otp-btn', true);
    document.getElementById('email-otp-error').textContent = '';

    try {
      const data = await API.verifyEmailOTP({ 
        challengeId: state.challengeId, 
        otp,
        userId: state.userId 
      });

      state.challengeId = data.challengeId;

      document.getElementById('sms-otp-target').textContent = `+91 ${state.registrationData.mobile}`;

      clearOTPInputs('sms-otp-form');
      showScreen('sms-otp');
      startOTPTimer('sms-otp', 'sms-timer', 165);
      startResendTimer('sms-resend', 'resend-sms-otp', 25);

      showToast('Email verified! Check your SMS for the next code.');

    } catch (error) {
      document.getElementById('email-otp-error').textContent = error.message;

      const inputs = document.querySelectorAll('#email-otp-form .otp-digit');
      inputs.forEach(i => i.classList.add('error'));

      setTimeout(() => {
        inputs.forEach(i => i.classList.remove('error'));
      }, 2000);
    } finally {
      setLoading('email-otp-btn', false);
    }
  }

  async function handleResendEmailOTP() {
    setLoading('resend-email-otp', true);

    try {
      const data = await API.resendEmailOTP({ userId: state.userId });
      state.challengeId = data.challengeId;

      clearOTPInputs('email-otp-form');
      startOTPTimer('email-otp', 'email-timer', 165);
      startResendTimer('email-resend', 'resend-email-otp', 25);

      showToast('New OTP sent to your email');
    } catch (error) {
      showToast(error.message, 'error');
    } finally {
      setLoading('resend-email-otp', false);
    }
  }

  async function handleVerifySMSOTP(e) {
    e.preventDefault();

    const otp = getOTPValue('sms-otp-form');

    if (otp.length !== 6) {
      document.getElementById('sms-otp-error').textContent = 'Please enter all 6 digits';
      return;
    }

    setLoading('sms-otp-btn', true);
    document.getElementById('sms-otp-error').textContent = '';

    try {
      await API.verifySMSOTP({ challengeId: state.challengeId, otp });

      clearAllTimers();
      showScreen('register-success');
      showToast('Registration complete! MFA is enabled.');

    } catch (error) {
      document.getElementById('sms-otp-error').textContent = error.message;

      const inputs = document.querySelectorAll('#sms-otp-form .otp-digit');
      inputs.forEach(i => i.classList.add('error'));

      setTimeout(() => {
        inputs.forEach(i => i.classList.remove('error'));
      }, 2000);
    } finally {
      setLoading('sms-otp-btn', false);
    }
  }

  async function handleResendSMSOTP() {
    setLoading('resend-sms-otp', true);

    try {
      const data = await API.resendSMSOTP({ userId: state.userId });
      state.challengeId = data.challengeId;

      clearOTPInputs('sms-otp-form');
      startOTPTimer('sms-otp', 'sms-timer', 165);
      startResendTimer('sms-resend', 'resend-sms-otp', 25);

      showToast('New OTP sent to your mobile');
    } catch (error) {
      showToast(error.message, 'error');
    } finally {
      setLoading('resend-sms-otp', false);
    }
  }

  // ==================== LOGIN FLOW ====================
  async function handleLogin(e) {
    e.preventDefault();

    const email = document.getElementById('login-email').value.trim();
    const password = document.getElementById('login-password').value;
    const rememberMe = document.getElementById('login-remember').checked;

    if (!email || !password) {
      showToast('Please enter email and password', 'error');
      return;
    }

    setLoading('login-btn', true);
    document.getElementById('login-error').classList.remove('show');

    try {
      const data = await API.login({ email, password, rememberMe });

      if (data.mfaRequired) {
        state.challengeId = data.challengeId;
        document.getElementById('login-otp-target').textContent = email;

        clearOTPInputs('login-otp-form');
        showScreen('login-otp');
        startOTPTimer('login-otp', 'login-otp-timer', 165);
        startResendTimer('login-resend', 'resend-login-otp', 25);

        showToast('MFA required. Check your email for OTP.');
      } else {
        state.user = data.user;
        await loadDashboard();
      }

    } catch (error) {
      document.getElementById('login-error').textContent = error.message;
      document.getElementById('login-error').classList.add('show');

      // Add error styling to inputs
      document.getElementById('login-email').classList.add('error');
      document.getElementById('login-password').classList.add('error');

      setTimeout(() => {
        document.getElementById('login-email').classList.remove('error');
        document.getElementById('login-password').classList.remove('error');
      }, 3000);
    } finally {
      setLoading('login-btn', false);
    }
  }

  async function handleVerifyLoginOTP(e) {
    e.preventDefault();

    const otp = getOTPValue('login-otp-form');
    const rememberMe = document.getElementById('login-remember')?.checked || false;

    if (otp.length !== 6) {
      document.getElementById('login-otp-error').textContent = 'Please enter all 6 digits';
      return;
    }

    setLoading('login-otp-btn', true);
    document.getElementById('login-otp-error').textContent = '';

    try {
      const data = await API.verifyLoginOTP({ 
        challengeId: state.challengeId, 
        otp,
        rememberMe 
      });

      state.user = data.user;
      clearAllTimers();
      await loadDashboard();
      showToast('Login successful!');

    } catch (error) {
      document.getElementById('login-otp-error').textContent = error.message;

      const inputs = document.querySelectorAll('#login-otp-form .otp-digit');
      inputs.forEach(i => i.classList.add('error'));

      setTimeout(() => {
        inputs.forEach(i => i.classList.remove('error'));
      }, 2000);
    } finally {
      setLoading('login-otp-btn', false);
    }
  }

  async function handleResendLoginOTP() {
    setLoading('resend-login-otp', true);

    try {
      // We need to re-login to get a new challenge
      const email = document.getElementById('login-email').value.trim();
      const password = document.getElementById('login-password').value;
      const data = await API.login({ email, password });

      state.challengeId = data.challengeId;

      clearOTPInputs('login-otp-form');
      startOTPTimer('login-otp', 'login-otp-timer', 165);
      startResendTimer('login-resend', 'resend-login-otp', 25);

      showToast('New OTP sent');
    } catch (error) {
      showToast(error.message, 'error');
    } finally {
      setLoading('resend-login-otp', false);
    }
  }

  // ==================== DASHBOARD ====================
  async function loadDashboard() {
    try {
      const data = await API.me();
      state.user = data.user;

      document.getElementById('dash-name').textContent = data.user.fullName;
      document.getElementById('dash-email').textContent = data.user.email;
      document.getElementById('dash-mobile').textContent = data.user.mobile;

      showScreen('dashboard');
      updateNav();
    } catch (error) {
      showToast('Session expired. Please login again.', 'error');
      showScreen('login');
    }
  }

  async function handleLogout() {
    try {
      await API.logout();
      state.user = null;
      state.jwtToken = null;
      showToast('Logged out successfully');
      showScreen('login');
    } catch (error) {
      showToast(error.message, 'error');
    }
  }

  // ==================== JWT TESTING ====================
  async function handleTestJWT() {
    const responseEl = document.getElementById('jwt-response');

    if (!state.jwtToken) {
      // Get token first
      const email = state.user?.email;
      if (!email) {
        responseEl.textContent = 'Error: Not logged in';
        return;
      }

      // Prompt for password
      const password = prompt('Enter your password to get JWT token:');
      if (!password) return;

      try {
        const tokenData = await API.getToken({ email, password });
        state.jwtToken = tokenData.accessToken;
        responseEl.textContent = `Token received!\nExpires in: ${tokenData.expiresIn}s`;
      } catch (error) {
        responseEl.textContent = `Error: ${error.message}`;
        return;
      }
    }

    // Test protected endpoint
    try {
      const data = await API.protected();
      responseEl.textContent = `✅ Access granted!\nUser: ${data.user.fullName}\nTime: ${data.timestamp}`;
    } catch (error) {
      responseEl.textContent = `❌ Access denied: ${error.message}`;
      state.jwtToken = null;
    }
  }

  // ==================== PASSWORD TOGGLE ====================
  function setupPasswordToggles() {
    document.querySelectorAll('.toggle-password').forEach(btn => {
      btn.addEventListener('click', () => {
        const targetId = btn.dataset.target;
        const input = document.getElementById(targetId);
        const eyeIcon = btn.querySelector('.eye-icon');
        const eyeOffIcon = btn.querySelector('.eye-off-icon');

        if (input.type === 'password') {
          input.type = 'text';
          eyeIcon.style.display = 'none';
          eyeOffIcon.style.display = 'inline';
        } else {
          input.type = 'password';
          eyeIcon.style.display = 'inline';
          eyeOffIcon.style.display = 'none';
        }
      });
    });
  }

  // ==================== NAVIGATION LINKS ====================
  function setupNavigation() {
    document.querySelectorAll('[data-screen]').forEach(el => {
      el.addEventListener('click', (e) => {
        e.preventDefault();
        const screen = el.dataset.screen;
        if (screen) {
          clearAllTimers();
          showScreen(screen);
        }
      });
    });
  }

  // ==================== CHECK SESSION ====================
  async function checkSession() {
    try {
      const data = await API.me();
      state.user = data.user;
      await loadDashboard();
    } catch {
      // No active session, stay on login
      showScreen('login');
    }
  }

  // ==================== INITIALIZATION ====================
  function init() {
    // Setup OTP inputs
    setupOTPInputs('email-otp-form');
    setupOTPInputs('sms-otp-form');
    setupOTPInputs('login-otp-form');

    // Setup password toggles
    setupPasswordToggles();

    // Setup navigation
    setupNavigation();

    // Form handlers
    document.getElementById('register-form')?.addEventListener('submit', handleRegister);
    document.getElementById('email-otp-form')?.addEventListener('submit', handleVerifyEmailOTP);
    document.getElementById('sms-otp-form')?.addEventListener('submit', handleVerifySMSOTP);
    document.getElementById('login-form')?.addEventListener('submit', handleLogin);
    document.getElementById('login-otp-form')?.addEventListener('submit', handleVerifyLoginOTP);

    // Resend handlers
    document.getElementById('resend-email-otp')?.addEventListener('click', handleResendEmailOTP);
    document.getElementById('resend-sms-otp')?.addEventListener('click', handleResendSMSOTP);
    document.getElementById('resend-login-otp')?.addEventListener('click', handleResendLoginOTP);

    // Other handlers
    document.getElementById('nav-logout')?.addEventListener('click', handleLogout);
    document.getElementById('test-jwt-btn')?.addEventListener('click', handleTestJWT);
    document.getElementById('goto-login-btn')?.addEventListener('click', () => showScreen('login'));
    document.getElementById('google-login-btn')?.addEventListener('click', () => {
      showToast('Google login coming soon!', 'warning');
    });

    // Password validation
    document.getElementById('reg-password')?.addEventListener('input', (e) => {
      validatePassword(e.target.value);
    });

    // Mobile number validation
    document.getElementById('reg-mobile')?.addEventListener('input', (e) => {
      e.target.value = e.target.value.replace(/\D/g, '').slice(0, 10);
    });

    // Check for existing session
    checkSession();
  }

  // Run when DOM is ready
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();

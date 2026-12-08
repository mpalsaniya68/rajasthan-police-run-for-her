import React, { useState, useEffect } from 'react';
import { 
  Lock, ArrowLeft, KeyRound, UserCheck, AlertTriangle, 
  Eye, EyeOff, Building2, ChevronRight, PackageCheck, Shield, LogIn
} from 'lucide-react';
import { apiAdminLogin, apiExpoLogin, apiAdminVerifyOtp, apiAdminResendOtp, apiForgotPasswordSendOtp, apiForgotPasswordReset } from '../services/api';
import { useLanguage } from '../context/LanguageContext';
import SvgCaptcha from './SvgCaptcha';

export const EXPO_COUNTERS = [
  { id: "auto", name: "✨ प्रोफ़ाइल के अनुसार स्वतः निर्धारित (Auto Detect Station)" },
  { id: "counter_01", name: "काउंटर-01 (21KM हाफ मैराथन - पुरुष)" },
  { id: "counter_02", name: "काउंटर-02 (21KM हाफ मैराथन - महिला)" },
  { id: "counter_03", name: "काउंटर-03 (10KM स्पीड चैलेंज - पुरुष)" },
  { id: "counter_04", name: "काउंटर-04 (10KM स्पीड चैलेंज - महिला)" },
  { id: "counter_05", name: "काउंटर-05 (5KM कम्युनिटी रन - समस्त)" },
  { id: "counter_06", name: "काउंटर-06 (2KM फन रन व परिवार)" },
  { id: "counter_07", name: "काउंटर-07 (पुलिस बल, VIP व मीडिया डेस्क)" },
  { id: "counter_08", name: "काउंटर-08 (सामान्य किट वितरण - डेस्क A)" },
  { id: "counter_09", name: "काउंटर-09 (सामान्य किट वितरण - डेस्क B)" },
  { id: "counter_10", name: "काउंटर-10 (हेल्पडेस्क व समस्या निवारण)" },
  { id: "gate_01", name: "गेट-01 (अल्बर्ट हॉल मुख्य प्रवेश - रेस डे)" },
  { id: "gate_02", name: "गेट-02 (रामनिवास बाग द्वार - रेस डे)" },
  { id: "gate_03", name: "गेट-03 (JLN मार्ग प्रवेश द्वार - रेस डे)" }
];

export function AdminLoginPage({ onNavigate, onLoginSuccess }) {
  const { isHindi } = useLanguage();
  const [accessType, setAccessType] = useState('phq'); // 'phq' | 'expo'
  const [operatorName, setOperatorName] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');

  // 2FA OTP States
  const [step, setStep] = useState('credentials'); // 'credentials' | 'otp' | 'forgot-request' | 'forgot-reset'
  const [tempToken, setTempToken] = useState('');
  const [maskedMobile, setMaskedMobile] = useState('');
  const [enteredOtp, setEnteredOtp] = useState('');
  const [simulatedOtp, setSimulatedOtp] = useState('');
  const [otpTimer, setOtpTimer] = useState(60);
  const [isVerifyingOtp, setIsVerifyingOtp] = useState(false);
  const [isResendingOtp, setIsResendingOtp] = useState(false);
  const [otpSuccessMessage, setOtpSuccessMessage] = useState('');

  // Forgot Password States
  const [fpIdentifier, setFpIdentifier] = useState('');
  const [fpResetToken, setFpResetToken] = useState('');
  const [fpMaskedMobile, setFpMaskedMobile] = useState('');
  const [fpSimulatedOtp, setFpSimulatedOtp] = useState('');
  const [fpOtp, setFpOtp] = useState('');
  const [fpNewPassword, setFpNewPassword] = useState('');
  const [fpConfirmPassword, setFpConfirmPassword] = useState('');
  const [fpShowNewPassword, setFpShowNewPassword] = useState(false);
  const [fpSuccessMessage, setFpSuccessMessage] = useState('');
  const [isResettingPassword, setIsResettingPassword] = useState(false);
  const [fpCaptchaToken, setFpCaptchaToken] = useState('');
  const [fpCaptchaText, setFpCaptchaText] = useState('');
  const [fpCaptchaRefresh, setFpCaptchaRefresh] = useState(0);
  const [loginCaptchaToken, setLoginCaptchaToken] = useState('');
  const [loginCaptchaText, setLoginCaptchaText] = useState('');
  const [loginCaptchaRefresh, setLoginCaptchaRefresh] = useState(0);

  // 60-second OTP countdown timer
  useEffect(() => {
    let interval = null;
    if (step === 'otp' && otpTimer > 0) {
      interval = setInterval(() => {
        setOtpTimer((prev) => (prev > 0 ? prev - 1 : 0));
      }, 1000);
    }
    return () => {
      if (interval) clearInterval(interval);
    };
  }, [step, otpTimer]);

  // Switch access level tab
  const handleAccessTypeChange = (type) => {
    setAccessType(type);
    setErrorMessage('');
    setUsername('');
    setPassword('');
  };

  // Submit Login (Step 1: ID & Password)
  const handleSubmit = async (e) => {
    if (e) e.preventDefault();

    // 1. Volunteer Expo & Gate Desk Login
    if (accessType === 'expo') {
      if (!operatorName.trim()) {
        setErrorMessage('कृपया वॉलंटियर आईडी, मोबाइल नंबर अथवा ऑपरेटर नाम दर्ज करें।');
        return;
      }
      if (!password.trim()) {
        setErrorMessage('कृपया सुरक्षा पासवर्ड अथवा पिन दर्ज करें।');
        return;
      }
      if (!loginCaptchaText.trim() || !loginCaptchaToken) {
        setErrorMessage(isHindi ? 'कृपया सुरक्षा कैप्चा (CAPTCHA) दर्ज करें।' : 'Please enter the security CAPTCHA.');
        return;
      }

      setIsLoading(true);
      setErrorMessage('');

      try {
        const res = await apiExpoLogin(operatorName.trim(), "", "", password.trim(), loginCaptchaToken, loginCaptchaText.trim());
        setIsLoading(false);

        if (res && res.success && res.requireOtp) {
          setStep('otp');
          setTempToken(res.tempToken || '');
          setMaskedMobile(res.maskedMobile || '');
          setSimulatedOtp(res.simulatedOtp || '');
          setOtpTimer(60);
          setEnteredOtp('');
          setErrorMessage('');
        } else if (res && res.success && res.user) {
          sessionStorage.setItem('rajpol_admin_auth', 'true');
          sessionStorage.setItem('rajpol_admin_user', JSON.stringify(res.user));
          if (res.token) {
            sessionStorage.setItem('rajpol_admin_token', res.token);
          }
          if (onLoginSuccess) {
            onLoginSuccess(res.user);
          }
        } else {
          setLoginCaptchaRefresh((k) => k + 1);
          setErrorMessage(res?.error || 'अमान्य एक्सपो सुरक्षा पासकोड! कृपया अधिकृत पिन दर्ज करें।');
        }
      } catch (err) {
        setIsLoading(false);
        setLoginCaptchaRefresh((k) => k + 1);
        console.error('Expo login error:', err);
        setErrorMessage('सर्वर से कनेक्ट करने में असमर्थ।');
      }
      return;
    }

    // 2. High Command (PHQ) Login
    if (!username.trim() || !password.trim()) {
      setErrorMessage('कृपया अधिकृत यूजर आईडी एवं पासवर्ड दोनों दर्ज करें।');
      return;
    }
    if (!loginCaptchaText.trim() || !loginCaptchaToken) {
      setErrorMessage(isHindi ? 'कृपया सुरक्षा कैप्चा (CAPTCHA) दर्ज करें।' : 'Please enter the security CAPTCHA.');
      return;
    }

    setIsLoading(true);
    setErrorMessage('');

    try {
      const res = await apiAdminLogin(username.trim(), password.trim(), loginCaptchaToken, loginCaptchaText.trim());
      setIsLoading(false);

      if (res && res.success && res.requireOtp) {
        setStep('otp');
        setTempToken(res.tempToken || '');
        setMaskedMobile(res.maskedMobile || '');
        setSimulatedOtp(res.simulatedOtp || '');
        setOtpTimer(60);
        setEnteredOtp('');
        setErrorMessage('');
      } else if (res && res.success && res.user) {
        sessionStorage.setItem('rajpol_admin_auth', 'true');
        sessionStorage.setItem('rajpol_admin_user', JSON.stringify(res.user));
        if (res.token) {
          sessionStorage.setItem('rajpol_admin_token', res.token);
        }
        if (onLoginSuccess) {
          onLoginSuccess(res.user);
        }
      } else {
        setLoginCaptchaRefresh((k) => k + 1);
        const errMsg = res?.error || 'अमान्य क्रेडेंशियल्स! कृपया सही अधिकृत पुलिस आईडी और पासवर्ड दर्ज करें।';
        setErrorMessage(errMsg);
      }
    } catch (err) {
      setIsLoading(false);
      setLoginCaptchaRefresh((k) => k + 1);
      console.error('Login error:', err);
      setErrorMessage('सर्वर से कनेक्ट करने में असमर्थ। कृपया पुनः प्रयास करें।');
    }
  };

  // Submit OTP Verification (Step 2: 2FA OTP)
  const handleVerifyOtp = async (e) => {
    if (e) e.preventDefault();
    if (!enteredOtp || enteredOtp.trim().length !== 6) {
      setErrorMessage("कृपया 6-अंकीय OTP दर्ज करें।");
      return;
    }

    setIsVerifyingOtp(true);
    setErrorMessage("");
    setOtpSuccessMessage("");

    try {
      const res = await apiAdminVerifyOtp(tempToken, enteredOtp.trim());
      setIsVerifyingOtp(false);

      if (res && res.success && res.user) {
        sessionStorage.setItem("rajpol_admin_auth", "true");
        sessionStorage.setItem("rajpol_admin_user", JSON.stringify(res.user));
        if (res.token) {
          sessionStorage.setItem("rajpol_admin_token", res.token);
        }
        if (onLoginSuccess) {
          onLoginSuccess(res.user);
        }
      } else {
        setErrorMessage(res?.error || "अमान्य OTP! कृपया पुनः प्रयास करें।");
      }
    } catch (err) {
      setIsVerifyingOtp(false);
      console.error("OTP verification error:", err);
      setErrorMessage("सर्वर से कनेक्ट करने में असमर्थ। कृपया पुनः प्रयास करें।");
    }
  };

  // Resend OTP
  const handleResendOtp = async () => {
    if (otpTimer > 0 || isResendingOtp) return;
    setIsResendingOtp(true);
    setErrorMessage("");
    setOtpSuccessMessage("");

    try {
      const res = await apiAdminResendOtp(tempToken);
      setIsResendingOtp(false);

      if (res && res.success) {
        setOtpTimer(60);
        setOtpSuccessMessage("नया OTP अधिकृत मोबाइल पर भेज दिया गया है।");
        if (res.simulatedOtp) {
          setSimulatedOtp(res.simulatedOtp);
        }
      } else {
        setErrorMessage(res?.error || "OTP पुनः भेजने में असमर्थ।");
      }
    } catch (err) {
      setIsResendingOtp(false);
      console.error("Resend OTP error:", err);
      setErrorMessage("सर्वर से कनेक्ट करने में असमर्थ।");
    }
  };

  // Back to ID/Password Screen
  const handleBackToCredentials = () => {
    setStep('credentials');
    setEnteredOtp('');
    setErrorMessage('');
    setOtpSuccessMessage('');
  };

  // Open Forgot Password Screen
  const handleOpenForgotPassword = () => {
    setFpIdentifier(accessType === 'expo' ? operatorName : username);
    setFpResetToken('');
    setFpMaskedMobile('');
    setFpSimulatedOtp('');
    setFpOtp('');
    setFpNewPassword('');
    setFpConfirmPassword('');
    setFpSuccessMessage('');
    setErrorMessage('');
    setStep('forgot-request');
  };

  // Forgot Password Step 1: Send OTP
  const handleForgotSendOtp = async (e) => {
    if (e) e.preventDefault();
    if (!fpIdentifier.trim()) {
      setErrorMessage(accessType === 'expo'
        ? 'कृपया वॉलंटियर आईडी या पंजीकृत मोबाइल नंबर दर्ज करें।'
        : 'कृपया अधिकारी आईडी (Username) या पंजीकृत मोबाइल नंबर दर्ज करें।');
      return;
    }

    if (!fpCaptchaText.trim()) {
      setErrorMessage(isHindi ? 'कृपया सुरक्षा कैप्चा (CAPTCHA) दर्ज करें।' : 'Please enter the security CAPTCHA.');
      return;
    }

    setIsResettingPassword(true);
    setErrorMessage('');
    setFpSuccessMessage('');

    try {
      const res = await apiForgotPasswordSendOtp(fpIdentifier.trim(), accessType, fpCaptchaToken, fpCaptchaText.trim());
      setIsResettingPassword(false);
      if (res && res.success && res.resetToken) {
        setFpResetToken(res.resetToken);
        setFpMaskedMobile(res.maskedMobile || '');
        setFpSimulatedOtp(res.simulatedOtp || '');
        setFpOtp('');
        setStep('forgot-reset');
      } else {
        setFpCaptchaRefresh((k) => k + 1);
        setErrorMessage(res?.error || 'OTP भेजने में असमर्थ। कृपया पुनः प्रयास करें।');
      }
    } catch {
      setIsResettingPassword(false);
      setFpCaptchaRefresh((k) => k + 1);
      setErrorMessage('सर्वर से कनेक्ट नहीं हो सका। कृपया पुनः प्रयास करें।');
    }
  };

  // Forgot Password Step 2: Verify OTP & Set New Password
  const handleForgotResetPassword = async (e) => {
    if (e) e.preventDefault();
    if (!fpOtp || fpOtp.trim().length < 6) {
      setErrorMessage('कृपया 6-अंकीय OTP दर्ज करें।');
      return;
    }
    if (!fpNewPassword || fpNewPassword.length < 8) {
      setErrorMessage('नया पासवर्ड कम से कम 8 अक्षरों का होना आवश्यक है।');
      return;
    }
    if (fpNewPassword !== fpConfirmPassword) {
      setErrorMessage('नया पासवर्ड और कन्फर्म पासवर्ड मेल नहीं खा रहे हैं।');
      return;
    }

    setIsResettingPassword(true);
    setErrorMessage('');

    try {
      const res = await apiForgotPasswordReset(fpResetToken, fpOtp.trim(), fpNewPassword);
      setIsResettingPassword(false);
      if (res && res.success) {
        setFpSuccessMessage(res.message || 'पासवर्ड सफलतापूर्वक बदल दिया गया है।');
        if (res.username) {
          if (accessType === 'expo') setOperatorName(res.username);
          else setUsername(res.username);
        }
        setPassword('');
        setStep('credentials');
      } else {
        setErrorMessage(res?.error || 'पासवर्ड रीसेट विफल रहा। कृपया पुनः प्रयास करें।');
      }
    } catch {
      setIsResettingPassword(false);
      setErrorMessage('सर्वर से कनेक्ट नहीं हो सका। कृपया पुनः प्रयास करें।');
    }
  };

  return (
    <div style={{
      minHeight: '100vh',
      background: '#f8fafc',
      color: '#0f172a',
      display: 'flex',
      flexDirection: 'column',
      position: 'relative'
    }}>
      {/* Clean Breadcrumb Bar */}
      <div style={{
        background: '#ffffff',
        borderBottom: '1px solid #e2e8f0',
        padding: '10px 16px',
        position: 'relative',
        zIndex: 10
      }}>
        <div className="container" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.82rem', color: '#64748b' }}>
            <span style={{ cursor: 'pointer', color: 'var(--police-navy-800)', fontWeight: 600 }} onClick={() => onNavigate('home')}>
              {isHindi ? 'मुख्य पृष्ठ' : 'Home'}
            </span>
            <span>/</span>
            <span style={{ color: '#0f172a', fontWeight: 700 }}>
              {isHindi ? 'प्रशासनिक लॉगिन' : 'Admin Login'}
            </span>
          </div>

          <button
            onClick={() => onNavigate('home')}
            style={{
              background: '#ffffff',
              color: '#0a1c3d',
              border: '1px solid #cbd5e1',
              borderRadius: '6px',
              padding: '6px 12px',
              fontSize: '0.78rem',
              fontWeight: 600,
              display: 'flex',
              alignItems: 'center',
              gap: '5px',
              cursor: 'pointer',
              transition: 'all 0.15s ease'
            }}
            onMouseOver={(e) => { e.currentTarget.style.background = '#f1f5f9'; }}
            onMouseOut={(e) => { e.currentTarget.style.background = '#ffffff'; }}
          >
            <ArrowLeft size={14} />
            <span>{isHindi ? 'वेबसाइट' : 'Website'}</span>
          </button>
        </div>
      </div>

      {/* Main Content Login Container - Positioned higher with clean spacing */}
      <main style={{
        flex: 1,
        display: 'flex',
        alignItems: 'flex-start',
        justifyContent: 'center',
        padding: '24px 12px 50px',
        position: 'relative',
        zIndex: 5
      }}>
        <div style={{
          width: '100%',
          maxWidth: '480px',
          background: '#ffffff',
          border: '1px solid #cbd5e1',
          borderRadius: '8px',
          boxShadow: '0 2px 8px rgba(0, 0, 0, 0.06)',
          overflow: 'hidden'
        }}>
          {/* Official Subtle Top Color Bar */}
          <div style={{ height: '4px', background: '#0b3a75' }}></div>

          {/* Official Government Card Header - Clean Light Sarkari Style */}
          <div style={{
            background: '#ffffff',
            padding: '20px 20px 14px',
            borderBottom: '1px solid #e2e8f0',
            textAlign: 'center'
          }}>
            <div style={{ 
              display: 'inline-flex', 
              alignItems: 'center',
              justifyContent: 'center',
              width: '46px',
              height: '46px',
              background: '#f0f4f8', 
              borderRadius: '50%', 
              marginBottom: '10px', 
              border: '1px solid #cbd5e1'
            }}>
              {step === 'otp' ? (
                <Lock size={22} color="#0b3a75" />
              ) : accessType === 'expo' ? (
                <PackageCheck size={24} color="#0b3a75" />
              ) : (
                <Shield size={24} color="#0b3a75" />
              )}
            </div>
            <h1 style={{ fontSize: '1.22rem', fontWeight: 800, margin: '0 0 4px', color: '#0f172a' }}>
              {step === 'otp'
                ? (isHindi ? 'OTP सत्यापन' : 'OTP Verification')
                : (step === 'forgot-request' || step === 'forgot-reset')
                  ? (isHindi ? 'पासवर्ड रीसेट' : 'Reset Password')
                  : (accessType === 'expo'
                      ? (isHindi ? 'एक्सपो किट व गेट स्कैनर लॉगिन' : 'Expo Kit & Gate Scanner Login')
                      : (isHindi ? 'प्रशासनिक लॉगिन' : 'Admin Login'))}
            </h1>
            <p style={{ margin: 0, fontSize: '0.82rem', color: '#64748b' }}>
              {step === 'otp'
                ? (isHindi ? 'अधिकृत मोबाइल पर प्रेषित 6-अंकीय OTP दर्ज करें' : 'Enter the 6-digit OTP sent to your registered mobile')
                : (step === 'forgot-request' || step === 'forgot-reset')
                  ? (isHindi ? 'पंजीकृत मोबाइल पर OTP सत्यापन द्वारा नया पासवर्ड सेट करें' : 'Verify OTP on your registered mobile to set a new password')
                  : (accessType === 'expo' 
                      ? (isHindi ? 'टी-शर्ट, चेस्ट बिब आवंटन व गेट एंट्री अधिकृत स्टेशन' : 'Authorized Station for Kit Handover & Gate Entry')
                      : (isHindi ? 'राजस्थान पुलिस मुख्यालय' : 'Rajasthan Police Headquarters'))}
            </p>
          </div>

          <div style={{ padding: '20px 18px' }}>
            {step === 'forgot-request' ? (
              <div>
                {errorMessage && (
                  <div style={{
                    background: '#fef2f2',
                    border: '1px solid #f87171',
                    color: '#991b1b',
                    padding: '10px 14px',
                    borderRadius: '6px',
                    fontSize: '0.82rem',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '8px',
                    marginBottom: '16px'
                  }}>
                    <AlertTriangle size={16} color="#dc2626" style={{ flexShrink: 0 }} />
                    <span>{errorMessage}</span>
                  </div>
                )}

                <form onSubmit={handleForgotSendOtp} autoComplete="off">
                  <div style={{ marginBottom: '16px' }}>
                    <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 700, color: '#1e293b', marginBottom: '6px' }}>
                      {accessType === 'expo'
                        ? (isHindi ? 'वॉलंटियर आईडी या पंजीकृत मोबाइल नंबर:' : 'Volunteer ID or Registered Mobile:')
                        : (isHindi ? 'अधिकारी आईडी (Username) या पंजीकृत मोबाइल:' : 'Officer ID (Username) or Registered Mobile:')}
                    </label>
                    <input
                      type="text"
                      autoComplete="off"
                      value={fpIdentifier}
                      onChange={(e) => setFpIdentifier(e.target.value)}
                      required
                      placeholder={accessType === 'expo'
                        ? (isHindi ? 'वॉलंटियर आईडी या पंजीकृत मोबाइल नंबर दर्ज करें' : 'Enter Volunteer ID or registered mobile number')
                        : (isHindi ? 'उपयोगकर्ता नाम या पंजीकृत मोबाइल नंबर दर्ज करें' : 'Enter Username or registered mobile number')}
                      style={{
                        width: '100%',
                        padding: '10px 12px',
                        background: '#ffffff',
                        border: '1.5px solid #cbd5e1',
                        borderRadius: '6px',
                        color: '#0f172a',
                        fontSize: '0.9rem',
                        outline: 'none',
                        boxSizing: 'border-box'
                      }}
                    />
                  </div>

                  <SvgCaptcha
                    value={fpCaptchaText}
                    onChange={setFpCaptchaText}
                    onTokenChange={setFpCaptchaToken}
                    isHindi={isHindi}
                    refreshKey={fpCaptchaRefresh}
                  />

                  <button
                    type="submit"
                    disabled={isResettingPassword}
                    style={{
                      width: '100%',
                      padding: '11px 16px',
                      background: '#0b3a75',
                      color: '#ffffff',
                      border: 'none',
                      borderRadius: '6px',
                      fontSize: '0.95rem',
                      fontWeight: 800,
                      cursor: isResettingPassword ? 'not-allowed' : 'pointer',
                      opacity: isResettingPassword ? 0.7 : 1
                    }}
                  >
                    {isResettingPassword ? (isHindi ? 'OTP भेजा जा रहा है...' : 'Sending OTP...') : (isHindi ? 'OTP भेजें →' : 'Send OTP →')}
                  </button>

                  <div style={{ marginTop: '14px', textAlign: 'center' }}>
                    <button
                      type="button"
                      onClick={handleBackToCredentials}
                      style={{ background: 'transparent', border: 'none', color: '#475569', fontSize: '0.8rem', fontWeight: 600, cursor: 'pointer', textDecoration: 'underline' }}
                    >
                      &larr; {isHindi ? 'लॉगिन स्क्रीन पर वापस जाएं' : 'Back to Login'}
                    </button>
                  </div>
                </form>
              </div>
            ) : step === 'forgot-reset' ? (
              <div>
                <div style={{
                  background: '#f8fafc',
                  border: '1px solid #e2e8f0',
                  borderRadius: '8px',
                  padding: '12px 14px',
                  marginBottom: '14px',
                  textAlign: 'center'
                }}>
                  <p style={{ margin: '0 0 3px', fontSize: '0.88rem', fontWeight: 700, color: '#0f172a' }}>
                    {isHindi ? `मोबाइल (+91 ${fpMaskedMobile}) पर भेजा गया 6-अंकीय OTP दर्ज करें` : `Enter 6-digit OTP sent to +91 ${fpMaskedMobile}`}
                  </p>
                  <p style={{ margin: 0, fontSize: '0.76rem', color: '#64748b' }}>
                    {isHindi ? 'यह OTP 10 मिनट के लिए मान्य है' : 'This OTP is valid for 10 minutes'}
                  </p>
                </div>

                {fpSimulatedOtp && (
                  <div style={{
                    background: '#eff6ff',
                    border: '1px solid #bfdbfe',
                    borderRadius: '6px',
                    padding: '8px 12px',
                    marginBottom: '14px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '8px',
                    fontSize: '0.8rem'
                  }}>
                    <span style={{ color: '#1e40af' }}>
                      डेमो कोड: <strong style={{ letterSpacing: '1px' }}>{fpSimulatedOtp}</strong>
                    </span>
                    <button
                      type="button"
                      onClick={() => setFpOtp(fpSimulatedOtp)}
                      style={{
                        background: '#2563eb',
                        color: '#ffffff',
                        border: 'none',
                        borderRadius: '4px',
                        padding: '4px 8px',
                        fontSize: '0.75rem',
                        fontWeight: 700,
                        cursor: 'pointer'
                      }}
                    >
                      Auto-Fill
                    </button>
                  </div>
                )}

                {errorMessage && (
                  <div style={{
                    background: '#fef2f2',
                    border: '1px solid #f87171',
                    color: '#991b1b',
                    padding: '10px 14px',
                    borderRadius: '6px',
                    fontSize: '0.82rem',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '8px',
                    marginBottom: '14px'
                  }}>
                    <AlertTriangle size={16} color="#dc2626" style={{ flexShrink: 0 }} />
                    <span>{errorMessage}</span>
                  </div>
                )}

                <form onSubmit={handleForgotResetPassword} autoComplete="off">
                  <div style={{ marginBottom: '12px' }}>
                    <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 700, color: '#1e293b', marginBottom: '4px' }}>
                      6-अंकीय OTP:
                    </label>
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={6}
                      autoComplete="one-time-code"
                      value={fpOtp}
                      onChange={(e) => setFpOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      required
                      placeholder="• • • • • •"
                      style={{ width: '100%', padding: '10px 12px', border: '1.5px solid #cbd5e1', borderRadius: '6px', fontSize: '1rem', fontWeight: 700, letterSpacing: '4px', textAlign: 'center', boxSizing: 'border-box' }}
                    />
                  </div>

                  <div style={{ marginBottom: '12px' }}>
                    <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 700, color: '#1e293b', marginBottom: '4px' }}>
                      {isHindi ? 'नया पासवर्ड (कम से कम 8 अक्षर):' : 'New Password (min 8 chars):'}
                    </label>
                    <div style={{ position: 'relative' }}>
                      <input
                        type={fpShowNewPassword ? 'text' : 'password'}
                        autoComplete="new-password"
                        value={fpNewPassword}
                        onChange={(e) => setFpNewPassword(e.target.value)}
                        required
                        minLength={8}
                        placeholder={isHindi ? 'नया मजबूत पासवर्ड दर्ज करें' : 'Enter strong new password'}
                        style={{ width: '100%', padding: '10px 38px 10px 12px', border: '1.5px solid #cbd5e1', borderRadius: '6px', fontSize: '0.9rem', boxSizing: 'border-box' }}
                      />
                      <button
                        type="button"
                        onClick={() => setFpShowNewPassword(!fpShowNewPassword)}
                        style={{ position: 'absolute', right: '8px', top: '50%', transform: 'translateY(-50%)', background: 'transparent', border: 'none', color: '#64748b', cursor: 'pointer' }}
                      >
                        {fpShowNewPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                      </button>
                    </div>
                  </div>

                  <div style={{ marginBottom: '16px' }}>
                    <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 700, color: '#1e293b', marginBottom: '4px' }}>
                      {isHindi ? 'नए पासवर्ड की पुष्टि करें (Confirm Password):' : 'Confirm New Password:'}
                    </label>
                    <input
                      type={fpShowNewPassword ? 'text' : 'password'}
                      autoComplete="new-password"
                      value={fpConfirmPassword}
                      onChange={(e) => setFpConfirmPassword(e.target.value)}
                      required
                      minLength={8}
                      placeholder={isHindi ? 'पासवर्ड दोबारा दर्ज करें' : 'Re-enter new password'}
                      style={{ width: '100%', padding: '10px 12px', border: '1.5px solid #cbd5e1', borderRadius: '6px', fontSize: '0.9rem', boxSizing: 'border-box' }}
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={isResettingPassword}
                    style={{
                      width: '100%',
                      padding: '11px 16px',
                      background: '#047857',
                      color: '#ffffff',
                      border: 'none',
                      borderRadius: '6px',
                      fontSize: '0.95rem',
                      fontWeight: 800,
                      cursor: isResettingPassword ? 'not-allowed' : 'pointer',
                      opacity: isResettingPassword ? 0.7 : 1
                    }}
                  >
                    {isResettingPassword ? (isHindi ? 'अपडेट हो रहा है...' : 'Updating...') : (isHindi ? 'पासवर्ड अपडेट करें ✓' : 'Update Password ✓')}
                  </button>

                  <div style={{ marginTop: '12px', textAlign: 'center' }}>
                    <button
                      type="button"
                      onClick={handleBackToCredentials}
                      style={{ background: 'transparent', border: 'none', color: '#475569', fontSize: '0.8rem', fontWeight: 600, cursor: 'pointer', textDecoration: 'underline' }}
                    >
                      &larr; {isHindi ? 'लॉगिन स्क्रीन पर वापस जाएं' : 'Back to Login'}
                    </button>
                  </div>
                </form>
              </div>
            ) : step === 'otp' ? (
              /* SCREEN 2: CLEAN OTP VERIFICATION SCREEN */
              <div>
                {/* Clean, Simple Notification Text without heavy words */}
                <div style={{
                  background: '#f8fafc',
                  border: '1px solid #e2e8f0',
                  borderRadius: '8px',
                  padding: '14px 16px',
                  marginBottom: '18px',
                  textAlign: 'center'
                }}>
                  <p style={{ margin: '0 0 4px', fontSize: '0.92rem', fontWeight: 700, color: '#0f172a' }}>
                    मोबाइल नंबर (+91 {maskedMobile}) पर भेजा गया 6-अंकीय OTP दर्ज करें
                  </p>
                  <p style={{ margin: 0, fontSize: '0.78rem', color: '#64748b' }}>
                    यह OTP 5 मिनट के लिए मान्य है
                  </p>
                </div>

                {/* Simulated OTP badge for dev/test mode when no live SMS gateway configured */}
                {simulatedOtp && (
                  <div style={{
                    background: '#eff6ff',
                    border: '1px solid #bfdbfe',
                    borderRadius: '6px',
                    padding: '10px 14px',
                    marginBottom: '18px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    fontSize: '0.82rem'
                  }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', color: '#1e40af' }}>
                      <KeyRound size={16} />
                      <span>डेमो कोड: <strong>{simulatedOtp}</strong></span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setEnteredOtp(simulatedOtp)}
                      style={{
                        background: '#2563eb',
                        color: '#ffffff',
                        border: 'none',
                        borderRadius: '4px',
                        padding: '4px 10px',
                        fontSize: '0.75rem',
                        fontWeight: 700,
                        cursor: 'pointer'
                      }}
                    >
                      स्वतः भरें (Auto-Fill)
                    </button>
                  </div>
                )}

                {/* OTP Resend Success Message */}
                {otpSuccessMessage && (
                  <div style={{
                    background: '#f0fdf4',
                    border: '1px solid #86efac',
                    color: '#166534',
                    padding: '10px 14px',
                    borderRadius: '6px',
                    fontSize: '0.82rem',
                    marginBottom: '16px'
                  }}>
                    {otpSuccessMessage}
                  </div>
                )}

                {/* Password Reset Success Banner */}
                {fpSuccessMessage && (
                  <div style={{
                    background: '#f0fdf4',
                    border: '1px solid #86efac',
                    color: '#166534',
                    padding: '10px 14px',
                    borderRadius: '6px',
                    fontSize: '0.82rem',
                    fontWeight: 700,
                    marginBottom: '16px'
                  }}>
                    {fpSuccessMessage}
                  </div>
                )}

                {/* Error Message Alert */}
                {errorMessage && (
                  <div style={{
                    background: '#fef2f2',
                    border: '1px solid #f87171',
                    color: '#991b1b',
                    padding: '10px 14px',
                    borderRadius: '6px',
                    fontSize: '0.82rem',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '8px',
                    marginBottom: '16px'
                  }}>
                    <AlertTriangle size={16} color="#dc2626" style={{ flexShrink: 0 }} />
                    <span>{errorMessage}</span>
                  </div>
                )}

                {/* OTP Input Form */}
                <form onSubmit={handleVerifyOtp} autoComplete="off">
                  <div style={{ marginBottom: '20px' }}>
                    <input
                      type="text"
                      inputMode="numeric"
                      pattern="[0-9]*"
                      maxLength={6}
                      autoComplete="one-time-code"
                      value={enteredOtp}
                      onChange={(e) => setEnteredOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      placeholder="• • • • • •"
                      autoFocus
                      required
                      style={{
                        width: '100%',
                        padding: '14px 16px',
                        fontSize: '1.5rem',
                        fontWeight: 800,
                        textAlign: 'center',
                        letterSpacing: '14px',
                        border: '2px solid #0b3a75',
                        borderRadius: '8px',
                        background: '#ffffff',
                        color: '#0f172a',
                        outline: 'none',
                        boxSizing: 'border-box'
                      }}
                    />
                  </div>

                  {/* Submit Button */}
                  <button
                    type="submit"
                    disabled={isVerifyingOtp || enteredOtp.length !== 6}
                    style={{
                      width: '100%',
                      padding: '12px 16px',
                      background: enteredOtp.length === 6 ? '#0b3a75' : '#94a3b8',
                      color: '#ffffff',
                      border: 'none',
                      borderRadius: '6px',
                      fontSize: '0.94rem',
                      fontWeight: 800,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '8px',
                      cursor: (isVerifyingOtp || enteredOtp.length !== 6) ? 'not-allowed' : 'pointer',
                      boxShadow: '0 2px 6px rgba(0, 0, 0, 0.12)',
                      transition: 'all 0.15s ease',
                      marginBottom: '16px'
                    }}
                  >
                    {isVerifyingOtp ? (
                      <span>{isHindi ? 'सत्यापन जारी...' : 'Verifying...'}</span>
                    ) : (
                      <>
                        <LogIn size={18} color="#ffffff" />
                        <span>{isHindi ? 'OTP सत्यापित करें' : 'Verify OTP'}</span>
                      </>
                    )}
                  </button>

                  {/* Resend and Back Navigation */}
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: '0.82rem', color: '#64748b' }}>
                    <button
                      type="button"
                      onClick={handleBackToCredentials}
                      style={{
                        background: 'transparent',
                        border: 'none',
                        color: '#0b3a75',
                        fontWeight: 600,
                        cursor: 'pointer',
                        padding: 0
                      }}
                    >
                      {isHindi ? '← वापस जाएं' : '← Go Back'}
                    </button>

                    {otpTimer > 0 ? (
                      <span>{isHindi ? `पुनः OTP भेजें (${otpTimer}s)` : `Resend OTP (${otpTimer}s)`}</span>
                    ) : (
                      <button
                        type="button"
                        onClick={handleResendOtp}
                        disabled={isResendingOtp}
                        style={{
                          background: 'transparent',
                          border: 'none',
                          color: '#0b3a75',
                          fontWeight: 700,
                          cursor: 'pointer',
                          padding: 0
                        }}
                      >
                        {isResendingOtp ? 'भेजा जा रहा है...' : 'पुनः OTP भेजें (Resend)'}
                      </button>
                    )}
                  </div>
                </form>
              </div>
            ) : (
              /* SCREEN 1: ID & PASSWORD LOGIN */
              <div>
                {/* 2-Tier Access Level Selection Tabs */}
                <div style={{ marginBottom: '18px' }}>
                  <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 700, color: '#334155', marginBottom: '8px' }}>
                    {isHindi ? 'लॉगिन प्रकार (Login Type):' : 'Login Type:'}
                  </label>
                  <div style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(2, 1fr)',
                    gap: '6px',
                    background: '#f1f5f9',
                    padding: '4px',
                    borderRadius: '8px',
                    border: '1px solid #e2e8f0'
                  }}>
                    <button
                      type="button"
                      onClick={() => handleAccessTypeChange('phq')}
                      style={{
                        padding: '10px 8px',
                        borderRadius: '6px',
                        border: accessType === 'phq' ? '1px solid #cbd5e1' : '1px solid transparent',
                        fontSize: '0.84rem',
                        fontWeight: 700,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '6px',
                        cursor: 'pointer',
                        transition: 'all 0.15s ease',
                        background: accessType === 'phq' ? '#ffffff' : 'transparent',
                        color: accessType === 'phq' ? '#0b3a75' : '#64748b',
                        boxShadow: accessType === 'phq' ? '0 1px 3px rgba(0,0,0,0.08)' : 'none'
                      }}
                    >
                      <Building2 size={16} color={accessType === 'phq' ? '#0b3a75' : '#64748b'} />
                      <span>{isHindi ? 'PHQ एडमिन' : 'PHQ Admin'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleAccessTypeChange('expo')}
                      style={{
                        padding: '10px 8px',
                        borderRadius: '6px',
                        border: accessType === 'expo' ? '1px solid #cbd5e1' : '1px solid transparent',
                        fontSize: '0.84rem',
                        fontWeight: 700,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '6px',
                        cursor: 'pointer',
                        transition: 'all 0.15s ease',
                        background: accessType === 'expo' ? '#ffffff' : 'transparent',
                        color: accessType === 'expo' ? '#047857' : '#64748b',
                        boxShadow: accessType === 'expo' ? '0 1px 3px rgba(0,0,0,0.08)' : 'none'
                      }}
                    >
                      <PackageCheck size={16} color={accessType === 'expo' ? '#047857' : '#64748b'} />
                      <span>{isHindi ? 'एक्सपो काउंटर' : 'Expo Counter'}</span>
                    </button>
                  </div>
                </div>

                {/* Password Reset Success Banner */}
                {fpSuccessMessage && (
                  <div style={{
                    background: '#f0fdf4',
                    border: '1px solid #86efac',
                    color: '#166534',
                    padding: '10px 14px',
                    borderRadius: '6px',
                    fontSize: '0.82rem',
                    fontWeight: 700,
                    marginBottom: '16px'
                  }}>
                    {fpSuccessMessage}
                  </div>
                )}

                {/* Error Message Alert */}
                {errorMessage && (
                  <div style={{
                    background: '#fef2f2',
                    border: '1px solid #f87171',
                    color: '#991b1b',
                    padding: '10px 14px',
                    borderRadius: '6px',
                    fontSize: '0.82rem',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '8px',
                    marginBottom: '18px'
                  }}>
                    <AlertTriangle size={16} color="#dc2626" style={{ flexShrink: 0 }} />
                    <span>{errorMessage}</span>
                  </div>
                )}

                {/* Login Form */}
                <form onSubmit={handleSubmit} autoComplete="off">
                  {/* If Expo Mode: Operator Name / Login ID */}
                  {accessType === 'expo' ? (
                    <div style={{ marginBottom: '16px' }}>
                      <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 700, color: '#1e293b', marginBottom: '6px' }}>
                        {isHindi ? 'वॉलंटियर आईडी / मोबाइल नंबर (Volunteer ID or Mobile):' : 'Volunteer ID or Mobile:'}
                      </label>
                      <div style={{ position: 'relative' }}>
                        <input
                          type="text"
                          autoComplete="off"
                          value={operatorName}
                          onChange={(e) => setOperatorName(e.target.value)}
                          required
                          placeholder={isHindi ? 'उदा. vol_rahul अथवा 9829012345' : 'e.g. vol_rahul or 9829012345'}
                          style={{
                            width: '100%',
                            padding: '10px 12px 10px 38px',
                            background: '#ffffff',
                            border: '1.5px solid #cbd5e1',
                            borderRadius: '6px',
                            color: '#0f172a',
                            fontSize: '0.9rem',
                            fontWeight: 600,
                            outline: 'none',
                            boxSizing: 'border-box'
                          }}
                        />
                        <UserCheck size={16} color="#64748b" style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)' }} />
                      </div>
                    </div>
                  ) : (
                    /* High Command Mode: Officer ID */
                    <div style={{ marginBottom: '16px' }}>
                      <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 700, color: '#1e293b', marginBottom: '6px' }}>
                        {isHindi ? 'उपयोगकर्ता नाम / अधिकारी आईडी (Username):' : 'Username / Officer ID:'}
                      </label>
                      <div style={{ position: 'relative' }}>
                        <input
                          type="text"
                          autoComplete="off"
                          value={username}
                          onChange={(e) => setUsername(e.target.value)}
                          required
                          placeholder={isHindi ? 'उपयोगकर्ता नाम / अधिकारी आईडी दर्ज करें' : 'Enter Username / Officer ID'}
                          style={{
                            width: '100%',
                            padding: '10px 12px 10px 38px',
                            background: '#ffffff',
                            border: '1.5px solid #cbd5e1',
                            borderRadius: '6px',
                            color: '#0f172a',
                            fontSize: '0.9rem',
                            outline: 'none',
                            transition: 'border-color 0.2s',
                            boxSizing: 'border-box'
                          }}
                          onFocus={(e) => e.target.style.borderColor = 'var(--police-navy-800)'}
                          onBlur={(e) => e.target.style.borderColor = '#cbd5e1'}
                        />
                        <UserCheck size={16} color="#64748b" style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)' }} />
                      </div>
                    </div>
                  )}

                  {/* Password */}
                  <div style={{ marginBottom: '20px' }}>
                    <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 700, color: '#1e293b', marginBottom: '6px' }}>
                      {accessType === 'expo'
                        ? (isHindi ? 'वॉलंटियर पासवर्ड (Password):' : 'Volunteer Password:')
                        : (isHindi ? 'पासवर्ड (Password):' : 'Password:')}
                    </label>
                    <div style={{ position: 'relative' }}>
                      <input
                        type={showPassword ? 'text' : 'password'}
                        autoComplete="new-password"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        required
                        placeholder={accessType === 'expo'
                          ? (isHindi ? 'वॉलंटियर पासवर्ड दर्ज करें' : 'Enter volunteer password')
                          : (isHindi ? 'पासवर्ड दर्ज करें' : 'Enter password')}
                        style={{
                          width: '100%',
                          padding: '10px 40px 10px 38px',
                          background: '#ffffff',
                          border: '1.5px solid #cbd5e1',
                          borderRadius: '6px',
                          color: '#0f172a',
                          fontSize: '0.9rem',
                          outline: 'none',
                          transition: 'border-color 0.2s',
                          boxSizing: 'border-box'
                        }}
                        onFocus={(e) => e.target.style.borderColor = 'var(--police-navy-800)'}
                        onBlur={(e) => e.target.style.borderColor = '#cbd5e1'}
                      />
                      <KeyRound size={16} color="#64748b" style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)' }} />
                      <button
                        type="button"
                        onClick={() => setShowPassword(!showPassword)}
                        style={{
                          position: 'absolute',
                          right: '10px',
                          top: '50%',
                          transform: 'translateY(-50%)',
                          background: 'transparent',
                          border: 'none',
                          color: '#64748b',
                          cursor: 'pointer',
                          padding: '4px'
                        }}
                        title={showPassword ? 'पासवर्ड छुपाएं' : 'पासवर्ड देखें'}
                      >
                        {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                      </button>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '6px' }}>
                      <button
                        type="button"
                        onClick={handleOpenForgotPassword}
                        style={{
                          background: 'transparent',
                          border: 'none',
                          padding: 0,
                          color: '#0b3a75',
                          fontSize: '0.78rem',
                          fontWeight: 700,
                          cursor: 'pointer',
                          textDecoration: 'underline'
                        }}
                      >
                        {isHindi ? 'पासवर्ड भूल गए?' : 'Forgot Password?'}
                      </button>
                    </div>
                  </div>

                  {/* Security CAPTCHA before Login / OTP Dispatch */}
                  <div style={{ marginBottom: '16px' }}>
                    <SvgCaptcha
                      value={loginCaptchaText}
                      onChange={setLoginCaptchaText}
                      onTokenChange={setLoginCaptchaToken}
                      isHindi={isHindi}
                      refreshKey={loginCaptchaRefresh}
                    />
                  </div>

                  {/* Submit Button */}
                  <button
                    type="submit"
                    disabled={isLoading || loginCaptchaText.trim().length < 5 || !loginCaptchaToken}
                    style={{
                      width: '100%',
                      padding: '12px 16px',
                      background: accessType === 'expo' ? '#047857' : '#0b3a75',
                      color: '#ffffff',
                      border: 'none',
                      borderRadius: '6px',
                      fontSize: '0.96rem',
                      fontWeight: 800,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '8px',
                      cursor: isLoading ? 'not-allowed' : 'pointer',
                      boxShadow: '0 2px 6px rgba(0, 0, 0, 0.12)',
                      transition: 'background 0.15s ease',
                      opacity: isLoading ? 0.7 : 1
                    }}
                    onMouseOver={(e) => {
                      if (!isLoading) e.currentTarget.style.background = accessType === 'expo' ? '#065f46' : '#082852';
                    }}
                    onMouseOut={(e) => {
                      if (!isLoading) e.currentTarget.style.background = accessType === 'expo' ? '#047857' : '#0b3a75';
                    }}
                  >
                    {isLoading ? (
                      <span>{isHindi ? 'कृपया प्रतीक्षा करें...' : 'Please wait...'}</span>
                    ) : (
                      <>
                        <LogIn size={18} color="#ffffff" />
                        <span>{isHindi ? 'लॉगिन करें' : 'Login'}</span>
                      </>
                    )}
                  </button>
                </form>
              </div>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}

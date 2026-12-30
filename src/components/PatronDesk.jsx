import React from 'react';
import { useLanguage } from '../context/LanguageContext';
import { Quote } from 'lucide-react';

export function PatronDesk() {
  const { isHindi } = useLanguage();

  return (
    <section id="patron-desk" style={{ background: '#ffffff', padding: '40px 0', borderTop: '1px solid var(--border-subtle)', borderBottom: '1px solid var(--border-subtle)' }}>
      <div className="patron-desk-wrapper">

        {/* 1. SECTION: MESSAGE FROM DIRECTOR GENERAL OF POLICE (DGP RAJASTHAN) */}
        <div style={{
          background: 'linear-gradient(135deg, #ffffff 0%, #f1f5f9 100%)',
          borderRadius: '16px',
          border: '2px solid var(--police-navy-200)',
          boxShadow: 'var(--shadow-md)',
          overflow: 'hidden',
          marginBottom: '0'
        }}>
          <div className="patron-desk-grid">
            {/* DGP Portrait & Designation */}
            <div style={{ textAlign: 'center', width: '100%', maxWidth: '360px', margin: '0 auto' }}>
              <div style={{
                position: 'relative',
                display: 'inline-block',
                width: '100%',
                maxWidth: '340px',
                height: '425px',
                borderRadius: '16px',
                padding: '4px',
                background: '#ffffff',
                border: '2px solid var(--police-gold-500)',
                boxShadow: '0 8px 24px rgba(10, 28, 61, 0.12)',
                overflow: 'hidden'
              }}>
                <img
                  src="/images/dgp_rajeev_sharma.jpg"
                  alt="DGP Rajeev Sharma, IPS"
                  loading="eager"
                  style={{
                    width: '100%',
                    height: '413px',
                    objectFit: 'cover',
                    objectPosition: 'top center',
                    borderRadius: '12px',
                    display: 'block'
                  }}
                />
              </div>
            </div>

            {/* DGP Official Written Message */}
            <div style={{ width: '100%' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '14px' }}>
                <span className="badge-gold">{isHindi ? 'महानिदेशक पुलिस, राजस्थान' : 'Director General of Police, Rajasthan'}</span>
              </div>
              {/* DGP Official Written Message Area */}
              <div style={{
                background: '#ffffff',
                borderRadius: '12px',
                border: '1px solid var(--border-medium)',
                boxShadow: 'inset 0 1px 3px rgba(10, 28, 61, 0.03)',
                padding: '24px clamp(20px, 3vw, 36px)',
                margin: '14px 0',
                position: 'relative',
                lineHeight: 1.75,
                color: 'var(--text-main)',
                fontSize: 'clamp(0.96rem, 1.05vw, 1.05rem)',
                width: '100%'
              }}>
                <Quote size={32} style={{ color: 'var(--police-gold-500)', opacity: 0.25, position: 'absolute', top: '16px', right: '16px' }} aria-hidden="true" />
                {isHindi ? (
                  <>
                    <p style={{ margin: '0 0 14px 0', textIndent: '16px' }}>
                      राजस्थान पुलिस सदैव “आमजन में विश्वास और अपराधियों में भय” के मूलमंत्र पर कार्य करती रही है। आज समाज की महिलाओं और बेटियों को केवल सुरक्षा का आश्वासन ही नहीं, बल्कि यह अटूट विश्वास भी दिलाया जाए कि प्रदेश का प्रत्येक मार्ग, विद्यालय, कार्यस्थल एवं बाजार उनके लिए निर्भय, सम्मानजनक और सुरक्षित है। महिला सुरक्षा केवल कानून-व्यवस्था का विषय नहीं, बल्कि पूरे समाज की सामूहिक जिम्मेदारी है। ‘RUN FOR HER’ इसी विचार और संकल्प की अभिव्यक्ति है।
                    </p>
                    <p style={{ margin: '0 0 14px 0', textIndent: '16px' }}>
                      ‘RUN FOR HER’ केवल एक दौड़ नहीं, बल्कि महिला सम्मान, सुरक्षा, साहस और सामूहिक जिम्मेदारी का प्रतीक है। यह आयोजन संदेश देता है कि प्रत्येक महिला को बिना किसी भय के अपने अधिकारों के साथ जीने, आगे बढ़ने और समाज में सक्रिय भूमिका निभाने का अवसर मिलना चाहिए। दिनांक 24 जनवरी 2027 को गुलाबी नगरी जयपुर के ऐतिहासिक अल्बर्ट हॉल से इस दौड़ का आयोजन किया जाएगा। इसमें पुलिस के जवान एवं अधिकारी, खिलाड़ी, स्कूल एवं कॉलेज के छात्र-छात्राएँ तथा आम नागरिक एक साथ दौड़कर महिला सुरक्षा के प्रति अपनी प्रतिबद्धता प्रदर्शित करेंगे।
                    </p>
                    <p style={{ margin: 0, textIndent: '16px' }}>
                      मैं राजस्थान के समस्त नागरिकों से सादर अपील करता हूँ कि वे दिनांक 24 जनवरी 2027 को अपने परिवार के साथ पधारें और नारी सम्मान एवं सुरक्षा के इस महायज्ञ में सहभागी बनें। आइए, हम सब मिलकर एक ऐसे समाज के निर्माण का संकल्प लें, जहाँ प्रत्येक महिला और बेटी निर्भय, सम्मानित एवं सुरक्षित जीवन जी सके।
                    </p>
                  </>
                ) : (
                  <>
                    <p style={{ margin: '0 0 14px 0' }}>
                      Rajasthan Police has always functioned on the core motto of “Trust in the common citizen, Fear in criminals”. Today, the women and daughters of our society must not merely be given assurances of safety, but an unshakable conviction that every road, school, workplace, and marketplace across the state is fearless, dignified, and safe for them. Women’s safety is not merely a matter of law and order, but a collective responsibility of the entire society. ‘RUN FOR HER’ is the expression of this very thought and resolve.
                    </p>
                    <p style={{ margin: '0 0 14px 0' }}>
                      ‘RUN FOR HER’ is not just a run, but a symbol of women’s dignity, security, courage, and collective responsibility. This event conveys the message that every woman must have the opportunity to live with her rights, progress, and play an active role in society without any fear. On 24 January 2027, this marathon will be held from the historic Albert Hall in the Pink City of Jaipur. Police personnel and officers, athletes, school and college students, and citizens will run together to demonstrate their commitment to women's safety.
                    </p>
                    <p style={{ margin: 0 }}>
                      I sincerely appeal to all citizens of Rajasthan to come forward with their families on 24 January 2027 and participate in this noble mission of women’s dignity and safety. Let us join hands and take a pledge to build a society where every woman and daughter can lead a fearless, respected, and safe life.
                    </p>
                  </>
                )}
              </div>

              {/* Official Stamp & Sign Off */}
              <div style={{
                marginTop: '22px',
                paddingTop: '16px',
                borderTop: '1px solid var(--border-medium)',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                flexWrap: 'wrap',
                gap: '12px'
              }}>
                <div>
                  <div style={{ fontSize: '0.9rem', fontWeight: 900, color: 'var(--police-navy-950)' }}>
                    {isHindi ? 'राजीव शर्मा, IPS' : 'Rajeev Sharma, IPS'}
                  </div>
                  <div style={{ fontSize: '0.78rem', color: 'var(--police-gold-700)', fontWeight: 700 }}>
                    {isHindi ? 'महानिदेशक पुलिस, राजस्थान' : 'Director General of Police, Rajasthan'}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

      </div>
    </section>
  );
}

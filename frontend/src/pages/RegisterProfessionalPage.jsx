import React, { useState, useEffect, useRef } from 'react';
import HoneypotField from '../components/HoneypotField';
import { usePageTitle } from '../utils/usePageTitle';
import { Link, useNavigate } from 'react-router-dom';
import LocationPicker from '../components/LocationPicker';
import SpecialtyCombobox from '../components/SpecialtyCombobox';
import DatePicker from '../components/DatePicker';
import PhoneVerification from '../components/PhoneVerification';
import DocumentUploadCard from '../components/DocumentUploadCard';
import { compressImage } from '../utils/imageCompressor';
import { validatePassword, EMAIL_REGEX, birthDateError } from '../utils/validation';

const STEP_TITLES = ['Tu cuenta', 'Tu identidad', 'Tu oficio'];

function RegisterProfessionalPage() {
  const honeypotRef = useRef(null);
  usePageTitle('Regístrate como profesional');
  const [showTermsModal, setShowTermsModal] = useState(false);
  const [showPrivacyModal, setShowPrivacyModal] = useState(false);
  const [showConditionsModal, setShowConditionsModal] = useState(false);
  const [formData, setFormData] = useState({
    name: '',
    email: '',
    password: '',
    specialty: '',
    bio: '',
    birth_date: '',
    customSpecialty: '',
    identity_card: '',
    phone_number: '',
    services_offered: '',
    has_store: false,
    store_address: '',
    latitude: null,
    longitude: null,
    action_radius: 10,
    legal_accepted: false,
    tutor_name: '',
    tutor_phone: '',
    hashtags: '',
  });
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [profileImageFile, setProfileImageFile] = useState(null);
  const [defensoriaPermitFile, setDefensoriaPermitFile] = useState(null);
  const [ciFrontFile, setCiFrontFile] = useState(null);
  const [felccRejapFile, setFelccRejapFile] = useState(null);
  const [ciBackFile, setCiBackFile] = useState(null);
  const [imagePreview, setImagePreview] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [step, setStep] = useState(1);
  const headingRef = useRef(null);
  const firstRender = useRef(true);
  const [isMinor, setIsMinor] = useState(false);
  const [isCompany, setIsCompany] = useState(false);
  // Todo lo que se pide y cómo se llama depende de si se registra una persona o un negocio
  const labels = isCompany
    ? {
      name: 'Nombre del negocio', namePlaceholder: 'Ej: Ferretería El Tornillo',
      date: 'Fecha de fundación del negocio',
      doc: 'NIT del negocio', docPlaceholder: 'Ej: 1028465029', docIcon: 'domain',
      front: 'Documento del NIT', frontIcon: 'receipt_long',
      back: 'Carnet del representante legal', backIcon: 'badge',
      frontMissing: 'Debes adjuntar el documento del NIT.',
      backMissing: 'Debes adjuntar el carnet del representante legal.',
    }
    : {
      name: 'Nombre completo', namePlaceholder: 'Tu nombre completo',
      date: 'Fecha de nacimiento',
      doc: 'Carnet de identidad (C.I.)', docPlaceholder: 'Ej: 12345678', docIcon: 'badge',
      front: 'Anverso del carnet de identidad', frontIcon: 'badge',
      back: 'Reverso del carnet de identidad', backIcon: 'badge',
      frontMissing: 'Debes adjuntar la imagen del anverso del carnet.',
      backMissing: 'Debes adjuntar la imagen del reverso del carnet.',
    };
  const [showVerificationModal, setShowVerificationModal] = useState(false);
  const navigate = useNavigate();

  useEffect(() => {
    if (formData.birth_date && !isCompany) {
      const birthDate = new Date(formData.birth_date);
      const today = new Date();
      let age = today.getFullYear() - birthDate.getFullYear();
      const m = today.getMonth() - birthDate.getMonth();
      if (m < 0 || (m === 0 && today.getDate() < birthDate.getDate())) {
        age--;
      }
      setIsMinor(age < 18);
    } else {
      setIsMinor(false);
    }
  }, [formData.birth_date, isCompany]);

  const handleChange = (e) => {
    const { name, value, type, checked } = e.target;

    if (name === 'identity_card' || name === 'phone_number' || name === 'tutor_phone') {
      const numericValue = value.replace(/[^0-9]/g, '');
      const maxLen = name === 'identity_card' ? 15 : 8;
      if (numericValue.length <= maxLen) {
        setFormData(prev => ({ ...prev, [name]: numericValue }));
      }
    } else if (name === 'hashtags') {
      const prevValue = formData.hashtags || '';
      let formatted = value;

      if (value.length >= prevValue.length && value.length > 0) {
        // Si no empieza con '#', le agregamos el '#' al principio
        if (!formatted.startsWith('#')) {
          formatted = '#' + formatted;
        }
        
        // Si termina con un espacio, agregamos ' #'
        if (formatted.endsWith(' ')) {
          if (!formatted.endsWith('  ') && !formatted.endsWith('# ')) {
            formatted = formatted.trim() + ' #';
          }
        }
        
        // Asegurar que cada palabra empiece con '#'
        const parts = formatted.split(' ');
        const processedParts = parts.map(part => {
          if (part.length > 0 && !part.startsWith('#')) {
            return '#' + part;
          }
          return part;
        });
        formatted = processedParts.join(' ');
        // Reemplazar múltiples '#' seguidos por uno solo
        formatted = formatted.replace(/#+/g, '#');
      }
      
      setFormData(prev => ({ ...prev, hashtags: formatted }));
    } else {
      setFormData(prev => ({ ...prev, [name]: type === 'checkbox' ? checked : value }));
    }

  };

  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    headingRef.current?.focus();
  }, [step]);

  const handleSpecialtyChange = (specialty) => {
    setFormData(prev => ({ ...prev, specialty }));
  };

  const handleImageChange = async (e) => {
    if (e.target.files && e.target.files[0]) {
      const file = e.target.files[0];
      const compressed = await compressImage(file);
      setProfileImageFile(compressed);
      setImagePreview(URL.createObjectURL(compressed));
    }
  };

  const handlePermitChange = async (e) => {
    if (e.target.files && e.target.files[0]) {
      const file = e.target.files[0];
      const compressed = await compressImage(file);
      setDefensoriaPermitFile(compressed);
    }
  };

  const handleFelccRejapChange = async (e) => {
    if (e.target.files && e.target.files[0]) {
      const file = e.target.files[0];
      const compressed = await compressImage(file);
      setFelccRejapFile(compressed);
    }
  };

  const handleLocationChange = (latlng) => {
    setFormData(prev => ({
      ...prev,
      latitude: latlng.lat,
      longitude: latlng.lng,
    }));
  };

  const handleAddressChange = (address) => {
    setFormData(prev => ({
      ...prev,
      store_address: address,
    }));
  };

  // Cada paso valida solo lo suyo; el envío vuelve a revisar los tres. Devuelve el mensaje de error o null
  const validateStep = (n) => {
    const f = formData;
    const empty = (key, label) => (!f[key] || !f[key].toString().trim()) && `El campo "${label}" es obligatorio.`;
    if (n === 1) {
      return empty('name', labels.name)
        || empty('email', 'Correo Electrónico')
        || (!EMAIL_REGEX.test(f.email) && 'Escribe un correo válido, por ejemplo nombre@correo.com.')
        || empty('password', 'Contraseña')
        || validatePassword(f.password)
        || empty('birth_date', labels.date)
        || birthDateError(f.birth_date, { isCompany })
        || (!profileImageFile && 'La foto de perfil del rostro es obligatoria para tu verificación.')
        || null;
    }
    if (n === 2) {
      return empty('identity_card', labels.doc)
        || (!ciFrontFile && labels.frontMissing)
        || (!ciBackFile && labels.backMissing)
        || empty('phone_number', 'Número de Celular')
        || (!/^[67]\d{7}$/.test(f.phone_number) && 'El número de celular debe ser un celular válido de Bolivia (8 dígitos, empezando con 6 o 7).')
        || (isMinor && (
          empty('tutor_name', 'Nombre del Tutor')
          || empty('tutor_phone', 'Celular del Tutor')
          || (!/^[67]\d{7}$/.test(f.tutor_phone) && 'El celular del tutor debe tener 8 dígitos y empezar con 6 o 7.')
          || (!defensoriaPermitFile && 'Debes adjuntar el permiso de la defensoría para menores de edad.')))
        || null;
    }
    return empty('specialty', 'Especialidad Principal')
      || (f.specialty === 'Otro' && empty('customSpecialty', 'Escribe tu especialidad'))
      || empty('bio', 'Biografía')
      || (!f.legal_accepted && 'Debes aceptar la Política de No Relación Laboral.')
      || null;
  };

  const goNext = () => {
    const message = validateStep(step);
    if (message) return setError(message);
    setError('');
    setStep(step + 1);
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    setSuccess('');
    // Enter en un paso intermedio avanza al siguiente en vez de enviar
    if (step < STEP_TITLES.length) return goNext();

    for (let n = 1; n <= STEP_TITLES.length; n++) {
      const message = validateStep(n);
      if (message) {
        setStep(n);
        return setError(message);
      }
    }
    setError('');
    setShowVerificationModal(true);
  };

  const handleVerificationSuccess = async (phoneVerificationToken) => {
    setShowVerificationModal(false);
    setError('');
    setSubmitting(true);
    setSuccess(phoneVerificationToken ? 'Celular verificado. Creando perfil profesional...' : 'Creando perfil profesional...');

    const submissionData = new FormData();
    const fullPhoneNumber = `+591${formData.phone_number}`;

    submissionData.append('is_company', isCompany ? 'true' : 'false');
    if (phoneVerificationToken) submissionData.append('phone_verification_token', phoneVerificationToken);
    submissionData.append('website', honeypotRef.current?.value || '');

    for (const key in formData) {
      if (key === 'phone_number') {
        submissionData.append(key, fullPhoneNumber);
      } else {
        submissionData.append(key, formData[key]);
      }
    }

    if (formData.specialty === 'Otro') {
      submissionData.set('specialty', formData.customSpecialty);
    }
    submissionData.delete('customSpecialty');

    if (profileImageFile) {
      submissionData.append('profileImage', profileImageFile);
    }

    if (defensoriaPermitFile) {
      submissionData.append('defensoriaPermit', defensoriaPermitFile);
    }

    if (ciFrontFile) {
      submissionData.append('ci_front', ciFrontFile);
    }
    if (ciBackFile) {
      submissionData.append('ci_back', ciBackFile);
    }

    if (felccRejapFile) {
      submissionData.append('felcc_rejap', felccRejapFile);
    }

    try {
      const response = await fetch(window.API_URL + '/api/register-professional', {
        method: 'POST',
        body: submissionData,
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.message || 'Error en el registro.');
      }

      setSuccess('¡Registro profesional exitoso! Ahora puedes iniciar sesión.');
      setTimeout(() => navigate('/login'), 3000);

    } catch (err) {
      setError(err.message);
      setSuccess('');
      setSubmitting(false);
    }
  };

  return (
    <>
      <header className="absolute top-0 left-0 w-full p-4 z-10">
        <Link to="/" aria-label="Volver al inicio" className="text-primary flex size-10 shrink-0 items-center justify-center rounded-full bg-white/50 hover:bg-white/80 dark:bg-slate-800/50 dark:hover:bg-slate-800/80 backdrop-blur-sm transition-colors">
          <span aria-hidden="true" className="material-symbols-outlined">close</span>
        </Link>
      </header>
      <div className="flex flex-col items-center justify-center min-h-screen p-4 bg-background-light dark:bg-background-dark">
        <div className="w-full max-w-md lg:max-w-3xl p-6 sm:p-8 space-y-5 bg-white dark:bg-slate-800 dark:ring-1 dark:ring-white/[0.06] rounded-3xl shadow-xl shadow-primary/5 dark:shadow-black/20">
          <div className="text-center">
            <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-primary dark:text-slate-100">Únete como Profesional</h1>
            <p className="text-sm text-muted dark:text-slate-400 mt-2 font-medium">Crea tu perfil para que miles de clientes te encuentren.</p>
          </div>

          {/* Selector de imagen de perfil (solo en el primer paso) */}
          {step === 1 && (
          <div className="group/photo flex flex-col items-center pt-2">
            <label htmlFor="profileImage" className="cursor-pointer group">
              <div className="w-24 h-24 rounded-full bg-slate-50 dark:bg-background-dark flex items-center justify-center text-muted dark:text-slate-400 ring-4 ring-primary/10 group-focus-within/photo:ring-primary dark:ring-slate-700 overflow-hidden relative">
                {imagePreview ? (
                  <img loading="lazy" decoding="async" src={imagePreview} alt="Vista previa" className="w-full h-full object-cover" />
                ) : (
                  <span aria-hidden="true" className="material-symbols-outlined text-5xl">add_a_photo</span>
                )}
                <div className="absolute inset-0 bg-black/50 flex items-center justify-center text-white opacity-0 group-hover:opacity-100 transition-opacity">
                  <span aria-hidden="true" className="material-symbols-outlined">edit</span>
                </div>
              </div>
            </label>
            <input id="profileImage" name="profileImage" type="file" accept="image/*" onChange={handleImageChange} className="sr-only" />
            <p className="text-xs font-bold text-muted dark:text-slate-400 mt-2 uppercase tracking-wider">Añadir foto de perfil</p>
          </div>
          )}

          <form onSubmit={handleSubmit} noValidate className="space-y-4">
            <HoneypotField inputRef={honeypotRef} />
            <div className="space-y-2">
              <h2 ref={headingRef} tabIndex={-1} className="font-display text-xl font-extrabold text-primary dark:text-white focus:outline-none">
                <span className="text-sm font-bold text-muted dark:text-slate-400 block">Paso {step} de {STEP_TITLES.length}</span>
                {STEP_TITLES[step - 1]}
              </h2>
              <div role="progressbar" aria-label="Progreso del registro" aria-valuemin={1} aria-valuemax={STEP_TITLES.length} aria-valuenow={step} className="flex gap-1.5">
                {STEP_TITLES.map((title, i) => (
                  <span key={title} className={`h-1.5 flex-1 rounded-full ${i < step ? 'bg-primary dark:bg-teal-400' : 'bg-slate-200 dark:bg-slate-700'}`} />
                ))}
              </div>
            </div>

            <div hidden={step !== 1} className="space-y-4">
            {/* Primero se elige el tipo: de eso dependen los nombres de los campos que siguen */}
            <div className="p-3.5 bg-slate-50/80 dark:bg-background-dark/50 rounded-2xl border border-primary/10 dark:border-slate-700 space-y-2">
              <p id="tipo-registro" className="text-xs font-bold text-primary/80 dark:text-slate-350 tracking-wider uppercase block">
                ¿Cómo te registras?
              </p>
              <div role="group" aria-labelledby="tipo-registro" className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <button
                  type="button"
                  aria-pressed={!isCompany}
                  onClick={() => setIsCompany(false)}
                  className={`py-2.5 px-3 rounded-xl font-bold text-xs flex items-center justify-center gap-2 transition-all cursor-pointer border ${
                    !isCompany
                      ? 'bg-primary text-white border-primary shadow-sm'
                      : 'bg-white dark:bg-slate-800 text-primary/70 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700/60'
                  }`}
                >
                  <span aria-hidden="true" className="material-symbols-outlined text-base">person</span>
                  <span>Profesional individual</span>
                </button>
                <button
                  type="button"
                  aria-pressed={isCompany}
                  onClick={() => setIsCompany(true)}
                  className={`py-2.5 px-3 rounded-xl font-bold text-xs flex items-center justify-center gap-2 transition-all cursor-pointer border ${
                    isCompany
                      ? 'bg-primary text-white border-primary shadow-sm'
                      : 'bg-white dark:bg-slate-800 text-primary/70 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700/60'
                  }`}
                >
                  <span aria-hidden="true" className="material-symbols-outlined text-base">domain</span>
                  <span>Negocio</span>
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div>
                <label htmlFor="name" className="text-xs font-bold text-primary/80 dark:text-slate-350 tracking-wider uppercase mb-1.5 block">{labels.name} <span className="text-red-700 dark:text-red-400" aria-hidden="true">*</span></label>
                <div className="relative">
                  <span aria-hidden="true" className="material-symbols-outlined absolute left-4 top-1/2 -translate-y-1/2 text-muted dark:text-slate-400 text-lg">person</span>
                  <input id="name" 
                    type="text" 
                    name="name" 
                    value={formData.name} 
                    onChange={handleChange} 
                    required 
                    className="w-full pl-11 pr-4 py-3 rounded-2xl bg-slate-50/50 dark:bg-background-dark/50 border border-primary/10 dark:border-slate-700 text-primary dark:text-slate-100 placeholder:text-slate-500 dark:placeholder:text-slate-500 focus:border-primary dark:focus:border-teal-500 focus:ring-4 focus:ring-primary/10 dark:focus:ring-teal-500/10 focus:outline-none transition-all duration-200" 
                    placeholder={labels.namePlaceholder}
                  />
                </div>
              </div>
              <div>
                <label htmlFor="email" className="text-xs font-bold text-primary/80 dark:text-slate-350 tracking-wider uppercase mb-1.5 block">Correo Electrónico <span className="text-red-700 dark:text-red-400" aria-hidden="true">*</span></label>
                <div className="relative">
                  <span aria-hidden="true" className="material-symbols-outlined absolute left-4 top-1/2 -translate-y-1/2 text-muted dark:text-slate-400 text-lg">alternate_email</span>
                  <input id="email" 
                    type="email" 
                    name="email" 
                    value={formData.email} 
                    onChange={handleChange} 
                    required 
                    className="w-full pl-11 pr-4 py-3 rounded-2xl bg-slate-50/50 dark:bg-background-dark/50 border border-primary/10 dark:border-slate-700 text-primary dark:text-slate-100 placeholder:text-slate-500 dark:placeholder:text-slate-500 focus:border-primary dark:focus:border-teal-500 focus:ring-4 focus:ring-primary/10 dark:focus:ring-teal-500/10 focus:outline-none transition-all duration-200" 
                    placeholder="ejemplo@correo.com"
                  />
                </div>
              </div>
            </div>
            <div>
              <label htmlFor="password" className="text-xs font-bold text-primary/80 dark:text-slate-350 tracking-wider uppercase mb-1.5 block">Contraseña <span className="text-red-700 dark:text-red-400" aria-hidden="true">*</span></label>
              <div className="relative">
                <span aria-hidden="true" className="material-symbols-outlined absolute left-4 top-1/2 -translate-y-1/2 text-muted dark:text-slate-400 text-lg">lock</span>
                <input id="password" 
                  type={showPassword ? 'text' : 'password'} 
                  name="password" 
                  value={formData.password} 
                  onChange={handleChange} 
                  required 
                  className="w-full pl-11 pr-12 py-3 rounded-2xl bg-slate-50/50 dark:bg-background-dark/50 border border-primary/10 dark:border-slate-700 text-primary dark:text-slate-100 placeholder:text-slate-500 dark:placeholder:text-slate-500 focus:border-primary dark:focus:border-teal-500 focus:ring-4 focus:ring-primary/10 dark:focus:ring-teal-500/10 focus:outline-none transition-all duration-200" 
                  placeholder="••••••••"
                />
                <button type="button" aria-label={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'} aria-pressed={showPassword} onClick={() => setShowPassword(!showPassword)} className="absolute right-4 top-1/2 -translate-y-1/2 text-muted dark:text-slate-400 hover:text-primary dark:hover:text-slate-200 transition-colors border-none bg-transparent cursor-pointer flex items-center justify-center">
                  <span key={showPassword ? 'visibility_off' : 'visibility'} aria-hidden="true" className="material-symbols-outlined icon-swap text-lg">{showPassword ? 'visibility_off' : 'visibility'}</span>
                </button>
              </div>

              {formData.password && formData.password.length > 0 && (
                <div className="mt-2 text-xs space-y-1 bg-slate-50 dark:bg-background-dark/50 p-3.5 rounded-2xl border border-primary/5 dark:border-slate-700 animate-feedback">
                  <p className="font-semibold text-primary/80 dark:text-slate-350 mb-1">Requisitos de la contraseña:</p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1">
                    <div className={`flex items-center gap-1.5 ${formData.password.length >= 8 ? 'text-green-600 dark:text-green-400' : 'text-red-700 dark:text-red-400'}`}>
                      <span key={formData.password.length >= 8 ? 'check' : 'close'} aria-hidden="true" className="material-symbols-outlined icon-swap text-[14px] font-bold">{formData.password.length >= 8 ? 'check' : 'close'}</span>
                      <span>Mínimo 8 caracteres</span>
                    </div>
                    <div className={`flex items-center gap-1.5 ${/[A-Z]/.test(formData.password) ? 'text-green-600 dark:text-green-400' : 'text-red-700 dark:text-red-400'}`}>
                      <span key={/[A-Z]/.test(formData.password) ? 'check' : 'close'} aria-hidden="true" className="material-symbols-outlined icon-swap text-[14px] font-bold">{/[A-Z]/.test(formData.password) ? 'check' : 'close'}</span>
                      <span>Una mayúscula (A-Z)</span>
                    </div>
                    <div className={`flex items-center gap-1.5 ${/[a-z]/.test(formData.password) ? 'text-green-600 dark:text-green-400' : 'text-red-700 dark:text-red-400'}`}>
                      <span key={/[a-z]/.test(formData.password) ? 'check' : 'close'} aria-hidden="true" className="material-symbols-outlined icon-swap text-[14px] font-bold">{/[a-z]/.test(formData.password) ? 'check' : 'close'}</span>
                      <span>Una minúscula (a-z)</span>
                    </div>
                    <div className={`flex items-center gap-1.5 ${/\d/.test(formData.password) ? 'text-green-600 dark:text-green-400' : 'text-red-700 dark:text-red-400'}`}>
                      <span key={/\d/.test(formData.password) ? 'check' : 'close'} aria-hidden="true" className="material-symbols-outlined icon-swap text-[14px] font-bold">{/\d/.test(formData.password) ? 'check' : 'close'}</span>
                      <span>Un número (0-9)</span>
                    </div>
                    <div className={`flex items-center gap-1.5 ${/[@$!%*?&._-]/.test(formData.password) ? 'text-green-600 dark:text-green-400' : 'text-red-700 dark:text-red-400'}`}>
                      <span key={/[@$!%*?&._-]/.test(formData.password) ? 'check' : 'close'} aria-hidden="true" className="material-symbols-outlined icon-swap text-[14px] font-bold">{/[@$!%*?&._-]/.test(formData.password) ? 'check' : 'close'}</span>
                      <span>Carácter especial (@$!%*?&._-)</span>
                    </div>
                  </div>
                </div>
              )}
            </div>

            <div>
              <DatePicker
                label={labels.date}
                value={formData.birth_date}
                onChange={(dateStr) => setFormData(prev => ({ ...prev, birth_date: dateStr }))}
              />
            </div>

            </div>

            <div hidden={step !== 2} className="space-y-4">

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  <div>
                    <label htmlFor="identity_card" className="text-xs font-bold text-primary/80 dark:text-slate-350 tracking-wider uppercase mb-1.5 block">
                      {labels.doc} <span className="text-red-700 dark:text-red-400" aria-hidden="true">*</span>
                    </label>
                    <div className="relative mb-3">
                      <span aria-hidden="true" className="material-symbols-outlined absolute left-4 top-1/2 -translate-y-1/2 text-muted dark:text-slate-400 text-lg">
                        {labels.docIcon}
                      </span>
                      <input id="identity_card"
                        type="text"
                        inputMode="numeric"
                        name="identity_card"
                        maxLength={15}
                        value={formData.identity_card}
                        onChange={handleChange}
                        placeholder={labels.docPlaceholder}
                        required
                        className="w-full pl-11 pr-4 py-3 rounded-2xl bg-slate-50/50 dark:bg-background-dark/50 border border-primary/10 dark:border-slate-700 text-primary dark:text-slate-100 placeholder:text-slate-500 dark:placeholder:text-slate-500 focus:border-primary dark:focus:border-teal-500 focus:ring-4 focus:ring-primary/10 dark:focus:ring-teal-500/10 focus:outline-none transition-all duration-200"
                      />
                    </div>
                    
                    <div className="space-y-3">
                      <DocumentUploadCard
                        label={labels.front}
                        file={ciFrontFile}
                        onFileChange={(newFile) => setCiFrontFile(newFile)}
                        onRemove={() => setCiFrontFile(null)}
                        required={true}
                        helpText="Foto nítida del frente del documento"
                        icon={labels.frontIcon}
                      />

                      <DocumentUploadCard
                        label={labels.back}
                        file={ciBackFile}
                        onFileChange={(newFile) => setCiBackFile(newFile)}
                        onRemove={() => setCiBackFile(null)}
                        required={true}
                        helpText="Foto nítida de la parte posterior"
                        icon={labels.backIcon}
                      />
                    </div>
                  </div>
                  <div>
                    <label htmlFor="phone_number" className="text-xs font-bold text-primary/80 dark:text-slate-350 tracking-wider uppercase mb-1.5 block">Número de Celular <span className="text-red-700 dark:text-red-400" aria-hidden="true">*</span></label>
                    <div className="flex rounded-2xl bg-slate-50/50 dark:bg-background-dark/50 border border-primary/10 dark:border-slate-700 focus-within:ring-4 focus-within:ring-primary/10 dark:focus-within:ring-teal-500/10 focus-within:border-primary dark:focus-within:border-teal-500 transition-all overflow-hidden">
                      <div className="flex items-center gap-1.5 px-3 bg-slate-200/40 dark:bg-slate-700 border-r border-primary/10 text-primary dark:text-slate-100 font-bold select-none text-sm">
                        <span>🇧🇴</span>
                        <span>+591</span>
                      </div>
                      <input id="phone_number"
                        type="tel"
                        inputMode="numeric"
                        name="phone_number"
                        value={formData.phone_number}
                        onChange={handleChange}
                        placeholder="7XXXXXXX"
                        required
                        className="w-full px-4 py-3 bg-transparent text-primary dark:text-slate-100 border-none outline-none focus:ring-0 text-sm"
                      />
                    </div>
                    <span className="text-xs text-muted dark:text-slate-400 block mt-1 leading-tight">
                      Escribe los 8 dígitos de tu celular, sin el +591.
                    </span>
                  </div>
                </div>

            {isMinor && (
              <div className="p-4 border-l-4 border-yellow-500 bg-yellow-50 dark:bg-yellow-900/10 rounded-r-2xl space-y-4 my-4">
                <p className="font-bold text-yellow-800 dark:text-yellow-300">Información Requerida para Menores de Edad</p>
                <div>
                  <label htmlFor="tutor_name" className="text-xs font-bold text-primary/80 dark:text-slate-350 tracking-wider uppercase mb-1.5 block">Nombre Completo del Padre/Madre o Tutor <span className="text-red-700 dark:text-red-400" aria-hidden="true">*</span></label>
                  <input id="tutor_name" 
                    type="text" 
                    name="tutor_name" 
                    value={formData.tutor_name} 
                    onChange={handleChange} 
                    required={isMinor} 
                    className="w-full px-4 py-3 rounded-2xl bg-slate-50/50 dark:bg-background-dark/50 border border-primary/10 dark:border-slate-700 text-primary dark:text-slate-100 placeholder:text-slate-500 dark:placeholder:text-slate-500 focus:border-primary dark:focus:border-teal-500 focus:ring-4 focus:ring-primary/10 dark:focus:ring-teal-500/10 focus:outline-none transition-all duration-200"
                    placeholder="Nombre completo del tutor"
                  />
                </div>
                <div>
                  <label htmlFor="tutor_phone" className="text-xs font-bold text-primary/80 dark:text-slate-350 tracking-wider uppercase mb-1.5 block">Celular del Padre/Madre o Tutor <span className="text-red-700 dark:text-red-400" aria-hidden="true">*</span></label>
                  <input id="tutor_phone" 
                    type="tel" 
                    inputMode="numeric"
                    maxLength={8}
                    name="tutor_phone" 
                    value={formData.tutor_phone} 
                    onChange={handleChange} 
                    required={isMinor} 
                    className="w-full px-4 py-3 rounded-2xl bg-slate-50/50 dark:bg-background-dark/50 border border-primary/10 dark:border-slate-700 text-primary dark:text-slate-100 placeholder:text-slate-500 dark:placeholder:text-slate-500 focus:border-primary dark:focus:border-teal-500 focus:ring-4 focus:ring-primary/10 dark:focus:ring-teal-500/10 focus:outline-none transition-all duration-200"
                    placeholder="7XXXXXXX"
                  />
                </div>
                <div>
                  <label htmlFor="defensoriaPermit" className="text-xs font-bold text-primary/85 dark:text-slate-350 block mb-1">Permiso de la Defensoría (PDF o Imagen) <span className="text-red-700 dark:text-red-400" aria-hidden="true">*</span></label>
                  <input id="defensoriaPermit" type="file" name="defensoriaPermit" onChange={handlePermitChange} required={isMinor} accept=".pdf,.jpg,.jpeg,.png" className="w-full text-xs text-primary/80 dark:text-slate-200 file:mr-4 file:py-2 file:px-4 file:rounded-xl file:border-0 file:text-xs file:font-semibold file:bg-primary/10 dark:file:bg-white/10 file:text-primary dark:file:text-white hover:file:bg-primary/20 dark:hover:file:bg-white/20 transition-all cursor-pointer" />
                </div>
              </div>
            )}
            </div>

            <div hidden={step !== 3} className="space-y-4">
                <div>
                  <label htmlFor="specialty" className="text-xs font-bold text-primary/80 dark:text-slate-350 tracking-wider uppercase mb-1.5 block">Especialidad Principal <span className="text-red-700 dark:text-red-400" aria-hidden="true">*</span></label>
                  <SpecialtyCombobox id="specialty" onSpecialtyChange={handleSpecialtyChange} initialValue={formData.specialty} />
                </div>

                {formData.specialty === 'Otro' && (
                  <div>
                    <label htmlFor="customSpecialty" className="text-xs font-bold text-primary/80 dark:text-slate-350 tracking-wider uppercase mb-1.5 block">Escribe tu especialidad</label>
                    <input id="customSpecialty" 
                      type="text" 
                      name="customSpecialty" 
                      value={formData.customSpecialty} 
                      onChange={handleChange} 
                      required 
                      className="w-full px-4 py-3 rounded-2xl bg-slate-50/50 dark:bg-background-dark/50 border border-primary/10 dark:border-slate-700 text-primary dark:text-slate-100 placeholder:text-slate-500 dark:placeholder:text-slate-500 focus:border-primary dark:focus:border-teal-500 focus:ring-4 focus:ring-primary/10 dark:focus:ring-teal-500/10 focus:outline-none transition-all duration-200" 
                      placeholder="Ej: Instalador de paneles solares"
                    />
                  </div>
                )}
                <div>
                  <label htmlFor="bio" className="text-xs font-bold text-primary/80 dark:text-slate-350 tracking-wider uppercase mb-1.5 block">Biografía o Descripción del Servicio <span className="text-red-700 dark:text-red-400" aria-hidden="true">*</span></label>
                  <textarea id="bio" 
                    name="bio" 
                    value={formData.bio} 
                    onChange={handleChange} 
                    required 
                    rows="4" 
                    className="w-full px-4 py-3 rounded-2xl bg-slate-50/50 dark:bg-background-dark/50 border border-primary/10 dark:border-slate-700 text-primary dark:text-slate-100 placeholder:text-slate-500 dark:placeholder:text-slate-500 focus:border-primary dark:focus:border-teal-500 focus:ring-4 focus:ring-primary/10 dark:focus:ring-teal-500/10 focus:outline-none transition-all duration-200"
                    placeholder="Describe tu experiencia, qué te hace diferente, etc."
                  ></textarea>
                </div>
                <div>
                  <label htmlFor="services_offered" className="text-xs font-bold text-primary/80 dark:text-slate-350 tracking-wider uppercase mb-1.5 block">Otros servicios que ofreces (Opcional)</label>
                  <textarea id="services_offered" 
                    name="services_offered" 
                    value={formData.services_offered} 
                    onChange={handleChange} 
                    rows="3" 
                    className="w-full px-4 py-3 rounded-2xl bg-slate-50/50 dark:bg-background-dark/50 border border-primary/10 dark:border-slate-700 text-primary dark:text-slate-100 placeholder:text-slate-500 dark:placeholder:text-slate-500 focus:border-primary dark:focus:border-teal-500 focus:ring-4 focus:ring-primary/10 dark:focus:ring-teal-500/10 focus:outline-none transition-all duration-200"
                    placeholder="Ej: Instalaciones eléctricas, mantenimiento de jardines, etc."
                  ></textarea>
                </div>
                <div>
                  <label htmlFor="hashtags" className="text-xs font-bold text-primary/80 dark:text-slate-350 tracking-wider uppercase mb-1.5 block">Hashtags / Trabajos Especiales (Opcional)</label>
                  <div className="relative">
                    <span aria-hidden="true" className="material-symbols-outlined absolute left-4 top-1/2 -translate-y-1/2 text-muted dark:text-slate-400 text-lg">tag</span>
                    <input id="hashtags"
                      type="text"
                      name="hashtags"
                      value={formData.hashtags}
                      onChange={handleChange}
                      className="w-full pl-11 pr-4 py-3 rounded-2xl bg-slate-50/50 dark:bg-background-dark/50 border border-primary/10 dark:border-slate-700 text-primary dark:text-slate-100 placeholder:text-slate-500 dark:placeholder:text-slate-500 focus:border-primary dark:focus:border-teal-500 focus:ring-4 focus:ring-primary/10 dark:focus:ring-teal-500/10 focus:outline-none transition-all duration-200"
                      placeholder="ej: #carpinteriaFina #reparacionNeveras"
                    />
                  </div>
                  <p className="text-xs text-muted dark:text-slate-400 mt-1 leading-tight">Añade palabras clave precedidas de # para destacar en servicios específicos.</p>
                </div>
                <div>
                  <label htmlFor="felcc_rejap" className="text-xs font-bold text-primary/85 dark:text-slate-350 block mb-1">Certificado FELCC/REJAP (Opcional)</label>
                  <input id="felcc_rejap" type="file" name="felcc_rejap" onChange={handleFelccRejapChange} accept=".pdf,.jpg,.jpeg,.png" className="w-full text-xs text-primary/80 dark:text-slate-200 file:mr-4 file:py-2 file:px-4 file:rounded-xl file:border-0 file:text-xs file:font-semibold file:bg-primary/10 dark:file:bg-white/10 file:text-primary dark:file:text-white hover:file:bg-primary/20 dark:hover:file:bg-white/20 transition-all cursor-pointer" />
                </div>
                <div className="flex items-center gap-3 p-3 bg-slate-50 dark:bg-background-dark/40 rounded-2xl border border-primary/5 dark:border-slate-750">
                  <input type="checkbox" name="has_store" id="has_store" checked={formData.has_store} onChange={handleChange} className="size-5 rounded text-primary focus:ring-primary" />
                  <label htmlFor="has_store" className="text-sm font-bold text-primary/80 dark:text-slate-250">Tengo una tienda o local físico</label>
                </div>
                {formData.has_store && (
                  <div className="space-y-2">
                    <p className="text-xs font-bold text-primary/80 dark:text-slate-350 tracking-wider uppercase block">Ubicación de la tienda o local</p>
                    <p className="text-xs text-muted dark:text-slate-400 mb-2 leading-tight">Busca una dirección o arrastra el marcador en el mapa para mayor precisión.</p>
                    <LocationPicker
                      onLocationChange={handleLocationChange}
                      address={formData.store_address}
                      onAddressChange={handleAddressChange}
                    />
                  </div>
                )}
                <div>
                  <label htmlFor="action_radius" className="text-xs font-bold text-primary/80 dark:text-slate-350 tracking-wider uppercase mb-1.5 block">
                    Radio de Acción (km) (Opcional)
                  </label>
                  <input inputMode="numeric" id="action_radius"
                    type="number"
                    name="action_radius"
                    value={formData.action_radius}
                    onChange={handleChange}
                    min="1"
                    max="50"
                    className="w-full px-4 py-3 rounded-2xl bg-slate-50/50 dark:bg-background-dark/50 border border-primary/10 dark:border-slate-700 text-primary dark:text-slate-100 placeholder:text-slate-500 dark:placeholder:text-slate-500 focus:border-primary dark:focus:border-teal-500 focus:ring-4 focus:ring-primary/10 dark:focus:ring-teal-500/10 focus:outline-none transition-all duration-200"
                  />
                  <span className="text-xs text-muted dark:text-slate-400 block mt-1">Ej: 10 (km)</span>
                </div>
            <div className="flex items-start gap-3 p-3 bg-slate-50 dark:bg-background-dark/40 rounded-2xl border border-primary/5 dark:border-slate-750">
              <input type="checkbox" name="legal_accepted" id="legal_accepted" checked={formData.legal_accepted} onChange={handleChange} required className="size-5 rounded text-primary focus:ring-primary mt-0.5 shrink-0" />
              <label htmlFor="legal_accepted" className="text-sm text-primary/70 dark:text-slate-350">
                He leído y acepto la{' '}
                <button type="button" onClick={() => setShowPrivacyModal(true)} className="font-bold text-primary dark:text-teal-400 underline hover:opacity-80 transition-opacity bg-transparent border-none p-0 inline cursor-pointer">
                  Política de Privacidad
                </button>
                , los{' '}
                <button type="button" onClick={() => setShowConditionsModal(true)} className="font-bold text-primary dark:text-teal-400 underline hover:opacity-80 transition-opacity bg-transparent border-none p-0 inline cursor-pointer">
                  Términos y Condiciones
                </button>{' '}
                y la{' '}
                <button type="button" onClick={() => setShowTermsModal(true)} className="font-bold text-primary dark:text-teal-400 underline hover:opacity-80 transition-opacity bg-transparent border-none p-0 inline cursor-pointer">
                  Política de No Relación Laboral
                </button>{' '}
                de SENN FIX. <span className="text-red-700 dark:text-red-400" aria-hidden="true">*</span>
              </label>
            </div>
            </div>

            {error && (
              <div role="alert" className="animate-feedback flex items-center gap-3 p-3 bg-red-500/10 border border-red-500/20 text-red-700 dark:text-red-400 rounded-xl text-sm font-semibold">
                <span aria-hidden="true" className="material-symbols-outlined shrink-0 text-xl">error</span>
                <span>{error}</span>
              </div>
            )}
            {success && (
              <div role="status" className="animate-feedback flex items-center gap-3 p-3 bg-teal-500/10 border border-teal-500/20 text-teal-700 dark:teal-400 rounded-xl text-sm font-semibold">
                <span aria-hidden="true" className="material-symbols-outlined shrink-0 text-xl">check_circle</span>
                <span>{success}</span>
              </div>
            )}
            <div className="flex gap-3">
              {step > 1 && (
                <button
                  type="button"
                  onClick={() => { setError(''); setStep(step - 1); }}
                  className="px-5 py-3.5 rounded-2xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-primary dark:text-teal-400 font-bold text-base cursor-pointer"
                >
                  Atrás
                </button>
              )}
              {step < STEP_TITLES.length ? (
                <button type="button" onClick={goNext} className="flex-1 w-full py-3.5 px-4 bg-gradient-to-r from-primary to-teal-800 dark:from-teal-400 dark:to-teal-500 text-white dark:text-slate-900 rounded-2xl font-bold text-base transition-all duration-200 hover:opacity-95 hover:shadow-lg hover:shadow-primary/10 dark:hover:shadow-teal-500/10 active:scale-95 border-none cursor-pointer">
                  Siguiente
                </button>
              ) : (
                <button type="submit" disabled={submitting} className="flex-1 w-full py-3.5 px-4 bg-gradient-to-r from-primary to-teal-800 dark:from-teal-400 dark:to-teal-500 text-white dark:text-slate-900 rounded-2xl font-bold text-base transition-all duration-200 hover:opacity-95 hover:shadow-lg hover:shadow-primary/10 dark:hover:shadow-teal-500/10 active:scale-95 border-none cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed">
                  {submitting ? 'Creando tu perfil…' : 'Crear perfil profesional'}
                </button>
              )}
            </div>
          </form>
          <div className="text-sm text-center space-y-3">
            <p className="text-muted dark:text-slate-400">¿Ya tienes una cuenta? <Link to="/login" className="font-bold text-primary dark:text-teal-400 hover:underline">Inicia sesión</Link></p>
            <p className="text-xs text-muted dark:text-slate-400">¿Buscas ayuda o contratar un servicio? <Link to="/register" className="font-bold text-primary dark:text-teal-400 hover:underline">Regístrate como cliente aquí</Link></p>
          </div>
        </div>
      </div>

      {/* Modal de Términos y Condiciones */}
      {showTermsModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm"
          onClick={() => setShowTermsModal(false)}
        >
          <div
            className="relative w-full max-w-2xl max-h-[85vh] bg-white dark:bg-slate-800 dark:ring-1 dark:ring-white/[0.06] text-slate-800 dark:text-slate-100 p-6 rounded-2xl shadow-2xl flex flex-col space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b pb-3 border-slate-200 dark:border-slate-700">
              <h3 className="font-display text-lg font-bold text-primary dark:text-slate-100">Política de No Relación Laboral</h3>
              <button
                type="button"
                onClick={() => setShowTermsModal(false)}
                className="text-slate-400 hover:text-slate-650 dark:hover:text-slate-200 transition-colors flex items-center justify-center bg-transparent border-none cursor-pointer p-1 rounded-full hover:bg-slate-100 dark:hover:bg-slate-700"
              >
                <span aria-hidden="true" className="material-symbols-outlined">close</span>
              </button>
            </div>
            <div className="space-y-4 text-sm leading-relaxed overflow-y-auto pr-2 max-h-[60vh]">
              <h4 className="font-display font-semibold text-base text-primary dark:text-slate-100">
                Política de No Relación Laboral y Términos de Servicio Independiente
              </h4>
              <p className="text-xs text-muted dark:text-slate-400">
                Última actualización: Julio 2026
              </p>

              <section className="space-y-2">
                <h5 className="font-display font-semibold text-primary dark:text-slate-200">1. Declaración de Independencia</h5>
                <p>
                  El presente documento regula los términos y condiciones de la relación entre los profesionales independientes y la plataforma <strong>SENN</strong> (Senn soluciones). Al registrarse como profesional, usted reconoce y acepta expresamente que <strong>SENN</strong> actúa únicamente como una plataforma de intermediación tecnológica que conecta a prestadores de servicios independientes con clientes que demandan dichos servicios.
                </p>
              </section>

              <section className="space-y-2">
                <h5 className="font-display font-semibold text-primary dark:text-slate-200">2. Ausencia de Vínculo Laboral (No Relación de Dependencia)</h5>
                <p>
                  Bajo ninguna circunstancia se considerará que existe un contrato de trabajo, relación de dependencia, subordinación ni vínculo laboral de ningún tipo entre el profesional y <strong>SENN</strong>.
                </p>
                <ul className="list-disc pl-5 space-y-1">
                  <li><strong>Autonomía Técnica:</strong> El profesional tiene absoluta libertad para decidir el método, los materiales y la forma de ejecución de los servicios solicitados por el cliente.</li>
                  <li><strong>Autonomía de Horarios:</strong> El profesional define libremente sus horas de disponibilidad, el número de horas que permanece en línea y los trabajos que decide aceptar o rechazar.</li>
                  <li><strong>Herramientas Propias:</strong> El profesional deberá proveerse de sus propias herramientas, vehículos, equipos y recursos necesarios para ejecutar el servicio acordado.</li>
                </ul>
              </section>

              <section className="space-y-2">
                <h5 className="font-display font-semibold text-primary dark:text-slate-200">3. Pagos y Responsabilidades Fiscales</h5>
                <p>
                  Los precios o tarifas del servicio son pactados de mutuo acuerdo entre el profesional y el cliente. El profesional es el único responsable de declarar y pagar cualquier impuesto, arancel o contribución social que corresponda según la legislación vigente en Bolivia. <strong>SENN</strong> no realiza retenciones de ley asociadas a salarios ni provee seguro médico, beneficios sociales, aguinaldos o vacaciones.
                </p>
              </section>

              <section className="space-y-2">
                <h5 className="font-display font-semibold text-primary dark:text-slate-200">4. Deslinde de Responsabilidad Legal</h5>
                <p>
                  Dado que <strong>SENN</strong> no tiene control directo sobre la calidad, el tiempo, la seguridad o la legalidad de los servicios provistos, la plataforma queda exonerada de toda responsabilidad por daños civiles, penales, laborales o comerciales que surjan de la interacción, negociación o contratación directa entre el cliente y el profesional.
                </p>
              </section>

              <section className="space-y-2">
                <h5 className="font-display font-semibold text-primary dark:text-slate-200">5. Protección de Datos y Privacidad (Art. 21 CPE)</h5>
                <p>
                  De acuerdo con el Artículo 21 de la Constitución Política del Estado de Bolivia, <strong>SENN FIX</strong> se compromete a resguardar de forma estrictamente privada y confidencial las imágenes de su Cédula de Identidad (anverso/reverso) y Certificados cargados en servidores seguros sin acceso público. Se aplicará de forma automática una marca de agua a sus documentos de identidad para evitar cualquier uso indebido de los mismos.
                </p>
              </section>
            </div>
            <div className="flex justify-end pt-3 border-t border-slate-200 dark:border-slate-700">
              <button
                type="button"
                onClick={() => setShowTermsModal(false)}
                className="bg-primary hover:bg-primary/95 text-white px-5 py-2.5 rounded-lg font-bold text-sm transition-colors border-none cursor-pointer"
              >
                Entendido
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal de Política de Privacidad */}
      {showPrivacyModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm"
          onClick={() => setShowPrivacyModal(false)}
        >
          <div
            className="relative w-full max-w-2xl max-h-[85vh] bg-white dark:bg-slate-800 dark:ring-1 dark:ring-white/[0.06] text-slate-800 dark:text-slate-100 p-6 rounded-2xl shadow-2xl flex flex-col space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b pb-3 border-slate-200 dark:border-slate-700">
              <h3 className="font-display text-lg font-bold text-primary dark:text-slate-100">Política de Privacidad</h3>
              <button
                type="button"
                onClick={() => setShowPrivacyModal(false)}
                className="text-slate-400 hover:text-slate-650 dark:hover:text-slate-200 transition-colors flex items-center justify-center bg-transparent border-none cursor-pointer p-1 rounded-full hover:bg-slate-100 dark:hover:bg-slate-700"
              >
                <span aria-hidden="true" className="material-symbols-outlined">close</span>
              </button>
            </div>
            <div className="space-y-4 text-sm leading-relaxed overflow-y-auto pr-2 max-h-[60vh] text-left">
              <h4 className="font-display font-semibold text-base text-primary dark:text-slate-100">
                Política de Privacidad y Protección de Datos Personales
              </h4>
              <p className="text-xs text-muted dark:text-slate-400">
                Última actualización: Julio 2026
              </p>

              <section className="space-y-2">
                <h5 className="font-display font-semibold text-primary dark:text-slate-205">1. Compromiso de Privacidad (Art. 21 CPE)</h5>
                <p>
                  De conformidad con el Artículo 21 de la Constitución Política del Estado Plurinacional de Bolivia, <strong>SENN FIX</strong> (Senn soluciones) se compromete a salvaguardar la intimidad, privacidad, honra y propia imagen de sus usuarios. Este documento describe cómo recolectamos, procesamos y resguardamos la información personal recopilada a través de la aplicación.
                </p>
              </section>

              <section className="space-y-2">
                <h5 className="font-display font-semibold text-primary dark:text-slate-205">2. Datos recopilados</h5>
                <p>
                  Para registrarse y utilizar el servicio de manera segura, recabamos los siguientes datos:
                </p>
                <ul className="list-disc pl-5 space-y-1">
                  <li><strong>Identificación:</strong> Nombre completo, correo electrónico, cédula de identidad y fecha de nacimiento.</li>
                  <li><strong>Contacto:</strong> Número de celular.</li>
                  <li><strong>Ubicación:</strong> Coordenadas geográficas a fin de ubicar profesionales locales cercanos en el mapa.</li>
                  <li><strong>Verificación KYC (Profesionales):</strong> Fotos del carnet de identidad, certificados de antecedentes (FELCC/REJAP) y foto de perfil del rostro.</li>
                </ul>
              </section>

              <section className="space-y-2">
                <h5 className="font-display font-semibold text-primary dark:text-slate-205">3. Finalidad del tratamiento de datos</h5>
                <p>
                  Los datos personales proporcionados se procesan con los siguientes fines exclusivos:
                </p>
                <ul className="list-disc pl-5 space-y-1">
                  <li>Facilitar la intermediación y contratación de servicios autónomos entre clientes y profesionales.</li>
                  <li>Cumplir con las obligaciones legales de verificación de identidad KYC para prevenir fraudes e inseguridad.</li>
                  <li>Enviar alertas, notificaciones transaccionales y actualizaciones sobre el estado de las solicitudes.</li>
                </ul>
              </section>

              <section className="space-y-2">
                <h5 className="font-display font-semibold text-primary dark:text-slate-205">4. Resguardo y Seguridad de los Datos</h5>
                <p>
                  Los archivos de verificación de identidad (fotos de cédulas de identidad, certificados de antecedentes) se almacenan de manera encriptada y segura, y solo están accesibles para auditorías internas de seguridad administrativa por parte de nuestro equipo autorizado. <strong>SENN FIX</strong> no venderá, cederá ni distribuirá sus datos personales a terceros sin su consentimiento expreso, excepto por mandamiento de ley de autoridad judicial competente.
                </p>
              </section>
            </div>
            <div className="flex justify-end pt-3 border-t border-slate-200 dark:border-slate-700">
              <button
                type="button"
                onClick={() => setShowPrivacyModal(false)}
                className="bg-primary hover:bg-primary/95 text-white px-5 py-2.5 rounded-lg font-bold text-sm transition-colors border-none cursor-pointer"
              >
                Entendido
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal de Términos y Condiciones */}
      {showConditionsModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm"
          onClick={() => setShowConditionsModal(false)}
        >
          <div
            className="relative w-full max-w-2xl max-h-[85vh] bg-white dark:bg-slate-800 dark:ring-1 dark:ring-white/[0.06] text-slate-800 dark:text-slate-100 p-6 rounded-2xl shadow-2xl flex flex-col space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b pb-3 border-slate-200 dark:border-slate-700">
              <h3 className="font-display text-lg font-bold text-primary dark:text-slate-100">Términos y Condiciones</h3>
              <button
                type="button"
                onClick={() => setShowConditionsModal(false)}
                className="text-slate-400 hover:text-slate-650 dark:hover:text-slate-200 transition-colors flex items-center justify-center bg-transparent border-none cursor-pointer p-1 rounded-full hover:bg-slate-100 dark:hover:bg-slate-700"
              >
                <span aria-hidden="true" className="material-symbols-outlined">close</span>
              </button>
            </div>
            <div className="space-y-4 text-sm leading-relaxed overflow-y-auto pr-2 max-h-[60vh] text-left">
              <h4 className="font-display font-semibold text-base text-primary dark:text-slate-100">
                Términos y Condiciones de Uso
              </h4>
              <p className="text-xs text-muted dark:text-slate-400">
                Última actualización: Julio 2026
              </p>

              <section className="space-y-2">
                <h5 className="font-display font-semibold text-primary dark:text-slate-200">1. Aceptación de los Términos</h5>
                <p>
                  Al descargar, registrarse o utilizar la plataforma tecnológica <strong>SENN FIX</strong> (Senn soluciones), usted acepta quedar vinculado de manera incondicional por los presentes Términos y Condiciones de Uso. Si usted no está de acuerdo con alguno de los puntos establecidos aquí, debe abstenerse de utilizar o acceder a los servicios de la plataforma.
                </p>
              </section>

              <section className="space-y-2">
                <h5 className="font-display font-semibold text-primary dark:text-slate-200">2. Objeto de la Plataforma</h5>
                <p>
                  <strong>SENN FIX</strong> actúa como un mero intermediario tecnológico facilitando el contacto entre clientes que buscan contratar asistencia y profesionales independientes debidamente calificados que ofrecen sus servicios de forma autónoma. <strong>SENN FIX</strong> no asume responsabilidad directa por el servicio prestado, la calidad del mismo ni los acuerdos privados a los que lleguen ambas partes.
                </p>
              </section>

              <section className="space-y-2">
                <h5 className="font-display font-semibold text-primary dark:text-slate-200">3. Cuentas de Usuario y Seguridad</h5>
                <p>
                  Al registrarse, usted se compromete a proporcionar información verídica, exacta y actualizada. Es su responsabilidad salvaguardar la confidencialidad de su contraseña y notificar inmediatamente a soporte técnico ante cualquier uso no autorizado de su cuenta.
                </p>
              </section>

              <section className="space-y-2">
                <h5 className="font-display font-semibold text-primary dark:text-slate-200">4. Regulación para Menores de Edad (Ley 548)</h5>
                <p>
                  Conforme a la Ley 548 del Código Niña, Niño y Adolescente del Estado Plurinacional de Bolivia, los menores entre 14 y 17 años podrán ofrecer sus servicios únicamente si cuentan con la autorización legal correspondiente de sus padres, madres o tutores legales y de la Defensoría de la Niñez. Los menores tienen prohibido registrarse para realizar cualquier tipo de trabajo considerado de alto riesgo (construcción pesada, alta tensión, etc.).
                </p>
              </section>

              <section className="space-y-2">
                <h5 className="font-display font-semibold text-primary dark:text-slate-200">5. Modificaciones y Actualizaciones</h5>
                <p>
                  Nos reservamos el derecho de enmendar o actualizar estos Términos y Condiciones en cualquier momento. El uso continuado de la plataforma tras dichas modificaciones constituirá su pleno consentimiento a las mismas.
                </p>
              </section>
            </div>
            <div className="flex justify-end pt-3 border-t border-slate-200 dark:border-slate-700">
              <button
                type="button"
                onClick={() => setShowConditionsModal(false)}
                className="bg-primary hover:bg-primary/95 text-white px-5 py-2.5 rounded-lg font-bold text-sm transition-colors border-none cursor-pointer"
              >
                Entendido
              </button>
            </div>
          </div>
        </div>
      )}
      {showVerificationModal && (
        <PhoneVerification
          phoneNumber={formData.phone_number}
          onVerified={handleVerificationSuccess}
          onClose={() => setShowVerificationModal(false)}
        />
      )}
    </>
  );
}

export default RegisterProfessionalPage;
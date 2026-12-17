import React, { useState, useEffect } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import LocationPicker from '../components/LocationPicker';
import { useAuth } from '../context/AuthContext';
import { useFeedback } from '../context/feedbackContext';
import { compressImage } from '../utils/imageCompressor';
import PhoneVerification from '../components/PhoneVerification';
import { toLocalBolivianNumber } from '../utils/phone';

function EditProfessionalPage() {
  const { id } = useParams();
  const { user, login } = useAuth();
  const { showToast } = useFeedback();
  const navigate = useNavigate();

  const [formData, setFormData] = useState(null);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [profileImageFile, setProfileImageFile] = useState(null);
  const [felccRejapFile, setFelccRejapFile] = useState(null);
  const [imagePreview, setImagePreview] = useState('');
  const [loading, setLoading] = useState(true);
  const [locationInterval, setLocationInterval] = useState(null); // Para el intervalo de envío de ubicación
  const [phoneToVerify, setPhoneToVerify] = useState(null); // Número nuevo pendiente de verificar por WhatsApp

  useEffect(() => {
    // Redirigir si el usuario no es el dueño del perfil
    if (user && user.id.toString() !== id) {
      navigate('/home');
    }

    const fetchProfileData = async () => {
      try {
        const response = await fetch(`${window.API_URL}/api/professionals/${id}`);
        if (!response.ok) throw new Error('No se pudo cargar la información del perfil.');
        const data = await response.json();
        setFormData({
          ...data,
          hashtags: data.hashtags || ''
        });
        setImagePreview(data.imageUrl);
        // Si el profesional está online al cargar, iniciar el envío de ubicación
        if (data.is_online) {
          const token = localStorage.getItem('token');
          startLocationUpdates(id, token);
        }
      } catch (err) {
        setError(err.message);
      } finally {
        setLoading(false);
      }
    };

    fetchProfileData();
  }, [id, user, navigate]);

  const handleChange = (e) => {
    const { name, value, type, checked } = e.target; // eslint-disable-next-line
    if (name === 'identity_card' || name === 'phone_number') {
      const numericValue = value.replace(/[^0-9]/g, '');
      setFormData(prev => ({ ...prev, [name]: numericValue }));
    } else if (name === 'hashtags') {
      const prevValue = formData.hashtags || '';
      let formatted = value;

      if (value.length >= prevValue.length && value.length > 0) {
        if (!formatted.startsWith('#')) {
          formatted = '#' + formatted;
        }
        if (formatted.endsWith(' ')) {
          if (!formatted.endsWith('  ') && !formatted.endsWith('# ')) {
            formatted = formatted.trim() + ' #';
          }
        }
        const parts = formatted.split(' ');
        const processedParts = parts.map(part => {
          if (part.length > 0 && !part.startsWith('#')) {
            return '#' + part;
          }
          return part;
        });
        formatted = processedParts.join(' ');
        formatted = formatted.replace(/#+/g, '#');
      }
      setFormData(prev => ({ ...prev, hashtags: formatted }));
    } else {
      setFormData(prev => ({ ...prev, [name]: type === 'checkbox' ? checked : value }));
    }
  };

  // Función para iniciar el envío de ubicación cada 30 segundos
  const startLocationUpdates = (professionalId, authToken) => {
    if (locationInterval) clearInterval(locationInterval); // Limpiar cualquier intervalo existente

    const interval = setInterval(() => {
      navigator.geolocation.getCurrentPosition(
        async (position) => {
          const { latitude, longitude } = position.coords;
          try {
            await fetch(`${window.API_URL}/api/professionals/${professionalId}/location`, {
              method: 'PUT',
              headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${authToken}`
              },
              body: JSON.stringify({ latitude, longitude })
            });
            console.log('Ubicación actualizada:', latitude, longitude);
          } catch (err) {
            console.error('Error al enviar ubicación:', err);
          }
        },
        (err) => {
          console.error('Error al obtener ubicación:', err);
          // Si hay un error de permisos, detener el envío de ubicación
          if (err.code === err.PERMISSION_DENIED) {
            showToast('Permiso de ubicación denegado. No podremos actualizar tu ubicación en tiempo real.');
            clearInterval(interval);
            setLocationInterval(null);
            setFormData(prev => ({ ...prev, is_online: false })); // Poner offline si no hay permisos
          }
        },
        { enableHighAccuracy: false, timeout: 10000, maximumAge: 10000 }
      );
    }, 30000); // Cada 30 segundos

    setLocationInterval(interval);
  };

  // Manejar el cambio de estado online/offline
  const handleOnlineStatusChange = async (e) => {
    const newIsOnline = e.target.checked;
    setFormData(prev => ({ ...prev, is_online: newIsOnline }));
    setError('');
    try {
      const authToken = localStorage.getItem('token');
      const response = await fetch(`${window.API_URL}/api/professionals/${id}/online-status`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${authToken}` },
        body: JSON.stringify({ is_online: newIsOnline })
      });
      if (!response.ok) throw new Error('Error al actualizar estado online.');
      if (newIsOnline) {
        startLocationUpdates(id, authToken); // Iniciar envío de ubicación
      } else {
        if (locationInterval) clearInterval(locationInterval); // Detener envío de ubicación
        setLocationInterval(null);
      }
    } catch (err) { setError(err.message); }
  };

  const handleImageChange = async (e) => {
    if (e.target.files && e.target.files[0]) {
      const file = e.target.files[0];
      const compressed = await compressImage(file);
      setProfileImageFile(compressed);
      setImagePreview(URL.createObjectURL(compressed));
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
    setFormData(prev => ({ ...prev, latitude: latlng.lat, longitude: latlng.lng }));
  };

  const handleAddressChange = (address) => {
    setFormData(prev => ({ ...prev, store_address: address }));
  };

  const handleSubmit = async (e, phoneVerificationToken) => {
    if (e) e.preventDefault();
    setError('');
    setSuccess('');

    const submissionData = new FormData();
    Object.keys(formData).forEach(key => {
      submissionData.append(key, formData[key]);
    });
    if (profileImageFile) {
      submissionData.append('profileImage', profileImageFile);
    }
    if (felccRejapFile) {
      submissionData.append('felcc_rejap', felccRejapFile);
    }
    if (phoneVerificationToken) {
      submissionData.append('phone_verification_token', phoneVerificationToken);
    }

    try {
      const token = localStorage.getItem('token');
      const response = await fetch(`${window.API_URL}/api/professionals/${id}`, {
        method: 'PUT',
        headers: { 'Authorization': `Bearer ${token}` },
        body: submissionData,
      });

      const data = await response.json();
      // Cambiar el celular exige verificar el nuevo número por WhatsApp
      if (response.status === 403 && data.code === 'PHONE_NOT_VERIFIED') {
        setPhoneToVerify(toLocalBolivianNumber(formData.phone_number));
        return;
      }
      if (!response.ok) throw new Error(data.message || 'Error al actualizar el perfil.');

      // Si el backend devuelve un nuevo token, lo actualizamos en el contexto.
      if (data.token) {
        login(data.token);
      }

      setSuccess('¡Perfil actualizado con éxito! Redirigiendo a tu perfil...');
      setTimeout(() => navigate('/my-profile', { replace: true }), 2000);

    } catch (err) {
      setError(err.message);
    }
  };

  const handleBack = () => {
    if (window.history.length > 1) {
      navigate(-1);
    } else {
      navigate(`/profile/${id}`);
    }
  };

  useEffect(() => {
    // Limpiar el intervalo al desmontar el componente
    return () => { if (locationInterval) clearInterval(locationInterval); };
  }, [locationInterval]);

  if (loading) return <div className="p-8 text-center">Cargando editor...</div>;
  if (error && !formData) return <div className="p-8 text-center text-red-500">{error}</div>;

  return (
    <>
      <header className="sticky top-0 z-40 flex items-center bg-background-light/80 dark:bg-monte-noche/80 backdrop-blur-md px-4 py-4 justify-between border-b border-primary/10 dark:border-slate-700">
        <button 
          type="button"
          onClick={handleBack} 
          className="text-primary dark:text-slate-200 flex size-10 shrink-0 items-center justify-center rounded-full hover:bg-primary/10 dark:hover:bg-slate-700 transition-colors border-none bg-transparent cursor-pointer"
        >
          <span className="material-symbols-outlined">arrow_back</span>
        </button>
        <h1 className="text-primary dark:text-slate-100 text-lg font-bold leading-tight tracking-tight flex-1 text-center pr-10">Editar Perfil Profesional</h1>
      </header>
      <div className="flex flex-col items-center justify-start min-h-screen pt-4 px-4 pb-32 bg-background-light dark:bg-background-dark">
        <div className="w-full max-w-md lg:max-w-3xl p-6 sm:p-8 space-y-5 bg-white dark:bg-slate-800 dark:ring-1 dark:ring-white/[0.06] rounded-3xl shadow-xl shadow-primary/5 dark:shadow-black/20">

          <div className="flex flex-col items-center pt-2">
            <label htmlFor="profileImage" className="cursor-pointer group">
              <div className="w-24 h-24 rounded-full bg-slate-50 dark:bg-background-dark flex items-center justify-center text-muted dark:text-slate-400 ring-4 ring-primary/10 dark:ring-slate-700 overflow-hidden relative">
                {imagePreview ? (
                  <img loading="lazy" decoding="async" src={imagePreview} alt="Vista previa" className="w-full h-full object-cover" />
                ) : (
                  <span className="material-symbols-outlined text-5xl">add_a_photo</span>
                )}
                <div className="absolute inset-0 bg-black/50 flex items-center justify-center text-white opacity-0 group-hover:opacity-100 transition-opacity">
                  <span className="material-symbols-outlined">edit</span>
                </div>
              </div>
            </label>
            <input id="profileImage" name="profileImage" type="file" accept="image/*" onChange={handleImageChange} className="hidden" />
            <p className="text-xs font-bold text-muted dark:text-slate-400 mt-2 uppercase tracking-wider">Actualizar foto de perfil</p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div>
                <label className="text-xs font-bold text-primary/80 dark:text-slate-350 tracking-wider uppercase mb-1.5 block">Nombre Completo o de Empresa</label>
                <div className="relative">
                  <span className="material-symbols-outlined absolute left-4 top-1/2 -translate-y-1/2 text-muted dark:text-slate-400 text-lg">person</span>
                  <input 
                    type="text" 
                    name="name" 
                    value={formData.name} 
                    onChange={handleChange} 
                    required 
                    className="w-full pl-11 pr-4 py-3 rounded-2xl bg-slate-50/50 dark:bg-background-dark/50 border border-primary/10 dark:border-slate-700 text-primary dark:text-slate-100 placeholder:text-slate-500 dark:placeholder:text-slate-500 focus:border-primary dark:focus:border-teal-500 focus:ring-4 focus:ring-primary/10 dark:focus:ring-teal-500/10 focus:outline-none transition-all duration-200 text-sm" 
                  />
                </div>
              </div>
              <div>
                <label className="text-xs font-bold text-primary/80 dark:text-slate-350 tracking-wider uppercase mb-1.5 block">Número de Celular</label>
                <div className="relative">
                  <span className="material-symbols-outlined absolute left-4 top-1/2 -translate-y-1/2 text-muted dark:text-slate-400 text-lg">call</span>
                  <input 
                    type="tel" 
                    inputMode="numeric" 
                    name="phone_number" 
                    value={formData.phone_number} 
                    onChange={handleChange} 
                    required 
                    className="w-full pl-11 pr-4 py-3 rounded-2xl bg-slate-50/50 dark:bg-background-dark/50 border border-primary/10 dark:border-slate-700 text-primary dark:text-slate-100 placeholder:text-slate-500 dark:placeholder:text-slate-500 focus:border-primary dark:focus:border-teal-500 focus:ring-4 focus:ring-primary/10 dark:focus:ring-teal-500/10 focus:outline-none transition-all duration-200 text-sm" 
                  />
                </div>
              </div>
            </div>

            <div>
              <label className="text-xs font-bold text-primary/80 dark:text-slate-350 tracking-wider uppercase mb-1.5 block">Especialidad Principal</label>
              <div className="relative">
                <span className="material-symbols-outlined absolute left-4 top-1/2 -translate-y-1/2 text-muted dark:text-slate-400 text-lg">work</span>
                <input 
                  type="text" 
                  name="specialty" 
                  value={formData.specialty} 
                  onChange={handleChange} 
                  required 
                  className="w-full pl-11 pr-4 py-3 rounded-2xl bg-slate-50/50 dark:bg-background-dark/50 border border-primary/10 dark:border-slate-700 text-primary dark:text-slate-100 placeholder:text-slate-500 dark:placeholder:text-slate-500 focus:border-primary dark:focus:border-teal-500 focus:ring-4 focus:ring-primary/10 dark:focus:ring-teal-500/10 focus:outline-none transition-all duration-200 text-sm" 
                />
              </div>
            </div>
            <div>
              <label className="text-xs font-bold text-primary/80 dark:text-slate-350 tracking-wider uppercase mb-1.5 block">Biografía o Descripción del Servicio</label>
              <textarea 
                name="bio" 
                value={formData.bio} 
                onChange={handleChange} 
                required 
                rows="4" 
                className="w-full px-4 py-3 rounded-2xl bg-slate-50/50 dark:bg-background-dark/50 border border-primary/10 dark:border-slate-700 text-primary dark:text-slate-100 placeholder:text-slate-500 dark:placeholder:text-slate-500 focus:border-primary dark:focus:border-teal-500 focus:ring-4 focus:ring-primary/10 dark:focus:ring-teal-500/10 focus:outline-none transition-all duration-200 text-sm"
              ></textarea>
            </div>
            <div>
              <label className="text-xs font-bold text-primary/80 dark:text-slate-350 tracking-wider uppercase mb-1.5 block">Otros servicios que ofreces (Opcional)</label>
              <textarea 
                name="services_offered" 
                value={formData.services_offered} 
                onChange={handleChange} 
                rows="3" 
                className="w-full px-4 py-3 rounded-2xl bg-slate-50/50 dark:bg-background-dark/50 border border-primary/10 dark:border-slate-700 text-primary dark:text-slate-100 placeholder:text-slate-500 dark:placeholder:text-slate-500 focus:border-primary dark:focus:border-teal-500 focus:ring-4 focus:ring-primary/10 dark:focus:ring-teal-500/10 focus:outline-none transition-all duration-200 text-sm"
              ></textarea>
            </div>
            <div>
              <label className="text-xs font-bold text-primary/80 dark:text-slate-350 tracking-wider uppercase mb-1.5 block">Hashtags / Trabajos Especiales (Opcional)</label>
              <div className="relative">
                <span className="material-symbols-outlined absolute left-4 top-1/2 -translate-y-1/2 text-muted dark:text-slate-400 text-lg">tag</span>
                <input 
                  type="text" 
                  name="hashtags" 
                  value={formData.hashtags} 
                  onChange={handleChange} 
                  placeholder="ej: #carpinteriaFina #reparacionNeveras" 
                  className="w-full pl-11 pr-4 py-3 rounded-2xl bg-slate-50/50 dark:bg-background-dark/50 border border-primary/10 dark:border-slate-700 text-primary dark:text-slate-100 placeholder:text-slate-500 dark:placeholder:text-slate-500 focus:border-primary dark:focus:border-teal-500 focus:ring-4 focus:ring-primary/10 dark:focus:ring-teal-500/10 focus:outline-none transition-all duration-200 text-sm" 
                />
              </div>
              <p className="text-xs text-muted dark:text-slate-400 mt-1 leading-tight">Añade palabras clave precedidas de # para destacar en servicios específicos.</p>
            </div>
            <div>
              <label className="text-xs font-bold text-primary/85 dark:text-slate-350 block mb-1">Certificado FELCC/REJAP (Opcional)</label>
              <input type="file" name="felcc_rejap" onChange={handleFelccRejapChange} accept=".pdf,.jpg,.jpeg,.png" className="w-full text-xs text-primary/80 dark:text-slate-200 file:mr-4 file:py-2 file:px-4 file:rounded-xl file:border-0 file:text-xs file:font-semibold file:bg-primary/10 dark:file:bg-white/10 file:text-primary dark:file:text-white hover:file:bg-primary/20 dark:hover:file:bg-white/20 transition-all cursor-pointer" />
              {formData.felcc_rejap_url && (
                <p className="text-xs text-muted dark:text-slate-400 mt-2 flex items-center gap-2">
                  <span>Archivo actual:</span>
                  <a href={formData.felcc_rejap_url} target="_blank" rel="noopener noreferrer" className="font-bold text-primary dark:text-teal-400 hover:underline">Ver certificado</a>
                  <button type="button" className="text-red-500 dark:text-red-400 hover:underline border-none bg-transparent cursor-pointer font-bold" onClick={() => setFormData(prev => ({ ...prev, felcc_rejap_url: null }))}>[Eliminar]</button>
                </p>
              )}
            </div>
            <div className="flex items-center gap-3 p-3 bg-slate-50 dark:bg-background-dark/40 rounded-2xl border border-primary/5 dark:border-slate-750">
              <input type="checkbox" name="has_store" id="has_store" checked={formData.has_store} onChange={handleChange} className="size-5 rounded text-primary focus:ring-primary" />
              <label htmlFor="has_store" className="text-sm font-bold text-primary/80 dark:text-slate-250">Tengo una tienda o local físico</label>
            </div>
            {formData.has_store && (
              <div className="space-y-2">
                <label className="text-xs font-bold text-primary/80 dark:text-slate-350 tracking-wider uppercase block">Ubicación de la Tienda o Local</label>
                <LocationPicker
                  onLocationChange={handleLocationChange}
                  address={formData.store_address}
                  onAddressChange={handleAddressChange}
                />
              </div>
            )}
            <div className="flex items-center gap-3 p-3 bg-slate-50 dark:bg-background-dark/40 rounded-2xl border border-primary/5 dark:border-slate-750">
              <input type="checkbox" name="is_online" id="is_online" checked={formData.is_online} onChange={handleOnlineStatusChange} className="size-5 rounded text-primary focus:ring-primary" />
              <label htmlFor="is_online" className="text-sm font-bold text-primary/80 dark:text-slate-250">Estoy disponible y online</label>
              {formData.is_online && <span className="text-xs text-muted dark:text-slate-400 leading-tight">(Tu ubicación se actualizará cada 30s)</span>}
            </div>
            <div>
              <label className="text-xs font-bold text-primary/80 dark:text-slate-350 tracking-wider uppercase mb-1.5 block">
                Radio de Acción (km) (Opcional)
              </label>
              <input inputMode="numeric"
                type="number"
                name="action_radius"
                value={formData.action_radius}
                onChange={handleChange}
                min="1"
                max="50"
                className="w-full px-4 py-3 rounded-2xl bg-slate-50/50 dark:bg-background-dark/50 border border-primary/10 dark:border-slate-700 text-primary dark:text-slate-100 placeholder:text-slate-500 dark:placeholder:text-slate-500 focus:border-primary dark:focus:border-teal-500 focus:ring-4 focus:ring-primary/10 dark:focus:ring-teal-500/10 focus:outline-none transition-all duration-200 text-sm"
              />
            </div>

            {error && (
              <div className="animate-feedback flex items-center gap-3 p-3 bg-red-500/10 border border-red-500/20 text-red-700 dark:text-red-400 rounded-xl text-sm font-semibold">
                <span className="material-symbols-outlined shrink-0 text-xl">error</span>
                <span>{error}</span>
              </div>
            )}
            {success && (
              <div className="animate-feedback flex items-center gap-3 p-3 bg-teal-500/10 border border-teal-500/20 text-teal-700 dark:text-teal-400 rounded-xl text-sm font-semibold">
                <span className="material-symbols-outlined shrink-0 text-xl">check_circle</span>
                <span>{success}</span>
              </div>
            )}
            <div className="text-center pt-4">
              <button 
                type="submit" 
                className="w-full py-3.5 px-4 bg-gradient-to-r from-primary to-teal-800 dark:from-teal-400 dark:to-teal-500 text-white dark:text-slate-900 rounded-2xl font-bold text-base transition-all duration-200 hover:opacity-95 hover:shadow-lg hover:shadow-primary/10 dark:hover:shadow-teal-500/10 active:scale-95 border-none cursor-pointer"
              >
                Guardar cambios
              </button>
            </div>
          </form>
        </div>
      </div>
      {phoneToVerify && (
        <PhoneVerification
          phoneNumber={phoneToVerify}
          onVerified={(phoneVerificationToken) => {
            setPhoneToVerify(null);
            handleSubmit(null, phoneVerificationToken);
          }}
          onClose={() => setPhoneToVerify(null)}
        />
      )}
    </>
  );
}

export default EditProfessionalPage;
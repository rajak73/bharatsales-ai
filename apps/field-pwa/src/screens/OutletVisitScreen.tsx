import { useState, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAttendance } from '../contexts/AttendanceContext';
import { VisitsService, UploadsService } from '@bharatsales/api-client';
import type { Outlet } from '@bharatsales/shared-types';
import { MapPin, CheckCircle2, AlertTriangle, Loader2, Navigation, ShoppingCart, IndianRupee, Camera, ChevronLeft } from 'lucide-react';
import CollectionScreen from './CollectionScreen';
import { compressImage } from '../utils/image';

/**
 * Local preview of a just-captured photo. Only ever a same-origin `blob:`
 * object URL (never a string taken from the file or the DOM), shown in an
 * <img>, so it cannot carry markup or a javascript: URL. The previous preview
 * URL is revoked so repeated retakes do not leak memory.
 */
function localPreviewUrl(file: File, previous: string | null): string | null {
  if (previous) URL.revokeObjectURL(previous);
  const url = URL.createObjectURL(file);
  return /^blob:/.test(url) ? url : null;
}

export function OutletVisitScreen() {
  const { state } = useLocation();
  const navigate = useNavigate();
  const outlet = state?.outlet as Outlet;

  const { activeSession } = useAttendance();
  const [visitStatus, setVisitStatus] = useState<'pending' | 'checking_in' | 'checked_in'>('pending');
  const [activeVisitId, setActiveVisitId] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showCollection, setShowCollection] = useState(false);
  const [shopfrontPhoto, setShopfrontPhoto] = useState<File | null>(null);
  const [photoPreviewUrl, setPhotoPreviewUrl] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  // Stable for this screen's lifetime so a retry after a dropped response
  // (request succeeded server-side but the client never saw it) reuses the
  // same key instead of creating a duplicate Visit.
  const [checkInIdempotencyKey] = useState(() => crypto.randomUUID());

  if (!outlet) {
    return <div className="p-4">Outlet data not found</div>;
  }

  if (showCollection) {
    return <CollectionScreen outletId={outlet.id} onBack={() => setShowCollection(false)} />;
  }

  const handlePhotoCapture = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setShopfrontPhoto(file);
    setPhotoPreviewUrl(localPreviewUrl(file, photoPreviewUrl));
  };

  const handleCheckIn = async () => {
    if (!activeSession) {
      setError('You must start your day before checking into an outlet.');
      return;
    }

    if (!shopfrontPhoto) {
      setError('A shopfront photo is mandatory for check-in.');
      return;
    }

    setVisitStatus('checking_in');
    setError(null);
    setNotice(null);

    if (!navigator.geolocation) {
      setError('Geolocation is not supported by your browser');
      setVisitStatus('pending');
      return;
    }

    navigator.geolocation.getCurrentPosition(
      async (position) => {
        try {
          const loc = {
            lat: position.coords.latitude,
            lng: position.coords.longitude,
            accuracy: position.coords.accuracy,
          };

          const compressed = await compressImage(shopfrontPhoto);
          const { url: photoUrl } = await UploadsService.uploadVisitPhoto(compressed, `visit-${outlet.id}.jpg`);

          const visit = await VisitsService.checkIn({
            outletId: outlet.id,
            ...loc,
            photoUrl,
            idempotencyKey: checkInIdempotencyKey
          });

          setActiveVisitId(visit._id);
          setVisitStatus('checked_in');

          if (visit.geotaggedOutlet) {
            setNotice({ ok: true, text: 'Location saved for this outlet. Future check-ins are verified against it.' });
          } else if (!visit.isWithinGeofence) {
            setNotice({ ok: false, text: 'This outlet has no GPS pin yet and your signal was too weak to save one, so this visit is unverified.' });
          }
        } catch (err: any) {
          setError(err.response?.data?.message || 'Failed to check in');
          setVisitStatus('pending');
        }
      },
      () => {
        setError(`Location access denied. Please enable GPS to check in.`);
        setVisitStatus('pending');
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
    );
  };

  const handleCheckOut = async () => {
    if (!activeVisitId) return;
    try {
      await VisitsService.checkOut(activeVisitId);
      navigate(-1);
    } catch (err: any) {
      setError(err.response?.data?.message || 'Failed to check out');
    }
  };

  return (
    <div className="min-h-screen bg-background pb-24">
      {/* Header */}
      <div className="bg-navy-900 px-4 pt-10 pb-4 text-white shadow-md rounded-b-2xl">
        <button onClick={() => navigate(-1)} className="mb-2 flex items-center gap-1 text-navy-200 hover:text-white">
          <ChevronLeft className="w-4 h-4" /> Back
        </button>
        <h1 className="text-xl font-bold text-white">{outlet.name}</h1>
        <p className="text-navy-200 text-sm flex items-center gap-1 mt-0.5">
          <MapPin className="w-4 h-4" /> {outlet.location?.address || 'Unknown Address'}
        </p>
      </div>

      <div className="p-4 space-y-4">
        {error && (
          <div className="p-4 bg-red-50 text-red-700 rounded-xl border border-red-100 text-sm font-medium">
            {error}
          </div>
        )}

        {notice && (
          <div className={`p-4 rounded-xl border flex items-start gap-3 ${notice.ok ? 'bg-green-50 text-green-800 border-green-200' : 'bg-amber-50 text-amber-800 border-amber-200'}`}>
            {notice.ok
              ? <CheckCircle2 className="w-5 h-5 flex-shrink-0 text-green-600" />
              : <AlertTriangle className="w-5 h-5 flex-shrink-0 text-amber-600" />}
            <p className="text-sm font-medium">{notice.text}</p>
          </div>
        )}

        {/* Visit Control Card */}
        <div className="bg-white rounded-2xl shadow-sm border border-border p-4">
          <h2 className="text-lg font-bold text-gray-900 mb-4">Visit Status</h2>
          
          {visitStatus === 'checked_in' ? (
            <div className="space-y-4">
              <div className="flex items-center gap-3 text-green-600 bg-green-50 p-4 rounded-xl">
                <CheckCircle2 className="w-6 h-6" />
                <span className="font-bold">Checked In</span>
              </div>
              
              <div className="grid grid-cols-2 gap-4">
                <button 
                  onClick={() => navigate('/catalog', { state: { outletId: outlet.id } })}
                  className="flex flex-col items-center justify-center p-4 bg-gray-50 rounded-xl border border-gray-200 hover:bg-gray-100"
                >
                  <ShoppingCart className="w-6 h-6 text-primary-600 mb-2" />
                  <span className="text-sm font-medium text-gray-700">Book Order</span>
                </button>
                <button 
                  onClick={() => setShowCollection(true)}
                  className="flex flex-col items-center justify-center p-4 bg-green-50 rounded-xl border border-green-200 hover:bg-green-100"
                >
                  <IndianRupee className="w-6 h-6 text-green-600 mb-2" />
                  <span className="text-sm font-medium text-green-700">Payment</span>
                </button>
                <button 
                  onClick={handleCheckOut}
                  className="flex flex-col items-center justify-center p-4 bg-red-50 rounded-xl border border-red-200 hover:bg-red-100 col-span-2"
                >
                  <Navigation className="w-6 h-6 text-red-600 mb-2" />
                  <span className="text-sm font-medium text-red-700">Check Out</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                capture="environment"
                className="hidden"
                onChange={handlePhotoCapture}
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="w-full flex items-center justify-center gap-2 py-3 px-4 bg-white border border-gray-200 hover:bg-gray-50 text-gray-700 rounded-xl font-medium"
              >
                <Camera className="w-5 h-5" />
                {shopfrontPhoto ? 'Retake Shopfront Photo' : 'Take Shopfront Photo'}
              </button>

              {photoPreviewUrl && (
                <img src={photoPreviewUrl} alt="Shopfront preview" className="w-full h-40 object-cover rounded-xl border border-gray-200" />
              )}

              <button
                onClick={handleCheckIn}
                disabled={visitStatus === 'checking_in' || !shopfrontPhoto}
                className="w-full flex items-center justify-center gap-2 py-4 px-4 bg-primary-600 hover:bg-primary-700 text-white rounded-xl text-lg font-bold shadow-lg shadow-primary-600/20 disabled:opacity-50"
              >
                {visitStatus === 'checking_in' ? (
                  <><Loader2 className="w-6 h-6 animate-spin" /> Checking in...</>
                ) : (
                  <><MapPin className="w-6 h-6" /> Check In to Outlet</>
                )}
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

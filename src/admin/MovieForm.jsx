import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { adminApi } from '../lib/api.js';
import { useToast } from './ui.jsx';
import { UploadIcon, CloseIcon, CheckIcon } from '../components/icons.jsx';

const YEARS = [2027, 2026, 2025, 2024, 2023, 2022];
const LANGUAGES = ['Telugu', 'Telugu (Dubbed)', 'Telugu / Hindi', 'Telugu / Tamil', 'Telugu / Kannada'];
const EMPTY = {
  title: '',
  releaseYear: '2026',
  language: 'Telugu',
  genre: '',
  description: '',
  privateUrl: '',
  status: 'published'
};

export default function MovieForm() {
  const { id } = useParams();
  const isEdit = Boolean(id);
  const toast = useToast();
  const navigate = useNavigate();
  const fileRef = useRef(null);

  const [values, setValues] = useState(EMPTY);
  const [posterFile, setPosterFile] = useState(null);
  const [preview, setPreview] = useState('');
  const [dragging, setDragging] = useState(false);
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(isEdit);
  const [loadError, setLoadError] = useState('');

  useEffect(() => {
    if (!isEdit) return undefined;
    let active = true;
    (async () => {
      try {
        const [movie, urlData] = await Promise.all([adminApi.movie(id), adminApi.movieUrl(id).catch(() => ({ url: '' }))]);
        if (!active) return;
        setValues({
          title: movie.title,
          releaseYear: String(movie.releaseYear),
          language: movie.language,
          genre: movie.genre,
          description: movie.description,
          privateUrl: urlData.url || '',
          status: movie.status === 'draft' ? 'draft' : 'published'
        });
        setPreview(movie.posterUrl || '');
      } catch (err) {
        if (active) setLoadError(err.message);
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [id, isEdit]);

  useEffect(() => {
    return () => {
      if (preview.startsWith('blob:')) URL.revokeObjectURL(preview);
    };
  }, [preview]);

  const setField = (key, value) => {
    setValues((prev) => ({ ...prev, [key]: value }));
    setErrors((prev) => ({ ...prev, [key]: '' }));
  };

  const pickFile = (file) => {
    if (!file) return;
    if (!['image/jpeg', 'image/jpg', 'image/png', 'image/webp'].includes(file.type)) {
      setErrors((prev) => ({ ...prev, poster: 'Poster must be JPG, JPEG, PNG or WebP.' }));
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setErrors((prev) => ({ ...prev, poster: 'Poster must be 5 MB or smaller.' }));
      return;
    }
    if (preview.startsWith('blob:')) URL.revokeObjectURL(preview);
    setPosterFile(file);
    setPreview(URL.createObjectURL(file));
    setErrors((prev) => ({ ...prev, poster: '' }));
  };

  const clearPoster = () => {
    if (preview.startsWith('blob:')) URL.revokeObjectURL(preview);
    setPosterFile(null);
    setPreview('');
    if (fileRef.current) fileRef.current.value = '';
  };

  const validate = () => {
    const next = {};
    if (!values.title.trim()) next.title = 'Movie title is required.';
    if (!values.releaseYear) next.releaseYear = 'Select a release year.';
    if (!values.language.trim()) next.language = 'Language is required.';
    if (!values.genre.trim()) next.genre = 'Genre is required.';
    if (!values.description.trim()) next.description = 'Description is required.';
    if (!values.privateUrl.trim()) next.privateUrl = 'Private movie URL is required.';
    else if (!/^https?:\/\//i.test(values.privateUrl.trim())) next.privateUrl = 'URL must start with http:// or https://';
    if (!isEdit && !posterFile) next.poster = 'Upload a poster image.';
    setErrors(next);
    return Object.keys(next).length === 0;
  };

  const submit = async (event) => {
    event.preventDefault();
    if (!validate()) {
      toast.push('Please fix the highlighted fields.', 'error');
      return;
    }
    setBusy(true);
    const form = new FormData();
    form.append('title', values.title.trim());
    form.append('releaseYear', values.releaseYear);
    form.append('language', values.language.trim());
    form.append('genre', values.genre.trim());
    form.append('description', values.description.trim());
    form.append('privateUrl', values.privateUrl.trim());
    form.append('status', values.status);
    if (posterFile) form.append('poster', posterFile);

    try {
      if (isEdit) {
        await adminApi.updateMovie(id, form);
        toast.push('Movie updated successfully!');
      } else {
        await adminApi.createMovie(form);
        toast.push(values.status === 'published' ? 'Movie Published Successfully!' : 'Draft saved successfully!');
      }
      navigate('/admin/movies');
    } catch (err) {
      toast.push(err.message, 'error');
      if (err.payload?.errors) setErrors(err.payload.errors);
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return <div className="notice">Loading movie…</div>;
  }

  if (loadError) {
    return <div className="notice warn">{loadError}</div>;
  }

  return (
    <form onSubmit={submit} className="stack">
      <div className="panel">
        <div className="panel-head">
          <h2>{isEdit ? 'Edit movie' : 'Add new movie'}</h2>
          <span className="panel-sub">
            {isEdit ? 'Changes go live immediately after saving.' : 'Publish to the public site or keep it as a draft.'}
          </span>
        </div>

        <div className="form-grid">
          <div>
            <div className="field">
              <label htmlFor="movie-title">
                Movie title<span className="req">*</span>
              </label>
              <input
                id="movie-title"
                className="input"
                value={values.title}
                onChange={(event) => setField('title', event.target.value)}
                placeholder="e.g. Pushpa 2: The Rule"
                maxLength={160}
              />
              {errors.title ? <span className="field-error">{errors.title}</span> : null}
            </div>

            <div className="form-row">
              <div className="field">
                <label htmlFor="movie-year">
                  Release year<span className="req">*</span>
                </label>
                <select
                  id="movie-year"
                  className="select"
                  value={values.releaseYear}
                  onChange={(event) => setField('releaseYear', event.target.value)}
                >
                  {YEARS.map((year) => (
                    <option key={year} value={year}>
                      {year}
                    </option>
                  ))}
                </select>
                {errors.releaseYear ? <span className="field-error">{errors.releaseYear}</span> : null}
              </div>
              <div className="field">
                <label htmlFor="movie-language">
                  Language<span className="req">*</span>
                </label>
                <input
                  id="movie-language"
                  className="input"
                  list="language-options"
                  value={values.language}
                  onChange={(event) => setField('language', event.target.value)}
                  maxLength={60}
                />
                <datalist id="language-options">
                  {LANGUAGES.map((language) => (
                    <option key={language} value={language} />
                  ))}
                </datalist>
                {errors.language ? <span className="field-error">{errors.language}</span> : null}
              </div>
            </div>

            <div className="field">
              <label htmlFor="movie-genre">
                Genre<span className="req">*</span>
              </label>
              <input
                id="movie-genre"
                className="input"
                value={values.genre}
                onChange={(event) => setField('genre', event.target.value)}
                placeholder="Action, Drama, Thriller"
                maxLength={120}
              />
              {errors.genre ? <span className="field-error">{errors.genre}</span> : null}
            </div>

            <div className="field">
              <label htmlFor="movie-description">
                Description<span className="req">*</span>
              </label>
              <textarea
                id="movie-description"
                className="textarea"
                value={values.description}
                onChange={(event) => setField('description', event.target.value)}
                placeholder="Short synopsis shown on the public movie card."
                maxLength={1200}
              />
              <span className="field-hint">{values.description.length}/1200 characters</span>
              {errors.description ? <span className="field-error">{errors.description}</span> : null}
            </div>

            <div className="field">
              <label htmlFor="movie-url">
                Private movie URL<span className="req">*</span>
              </label>
              <input
                id="movie-url"
                className="input"
                value={values.privateUrl}
                onChange={(event) => setField('privateUrl', event.target.value)}
                placeholder="https://…"
                spellCheck="false"
              />
              <span className="field-hint">Stored server-side. Only signed-in administrators can read this URL.</span>
              {errors.privateUrl ? <span className="field-error">{errors.privateUrl}</span> : null}
            </div>

            <div className="field">
              <label>Publish status</label>
              <div className="segmented">
                <label className={values.status === 'published' ? 'checked' : ''}>
                  <input
                    type="radio"
                    name="status"
                    value="published"
                    checked={values.status === 'published'}
                    onChange={() => setField('status', 'published')}
                  />
                  Publish now
                </label>
                <label className={values.status === 'draft' ? 'checked' : ''}>
                  <input
                    type="radio"
                    name="status"
                    value="draft"
                    checked={values.status === 'draft'}
                    onChange={() => setField('status', 'draft')}
                  />
                  Save as draft
                </label>
              </div>
            </div>
          </div>

          <div>
            <div className="field">
              <label>
                Movie poster<span className="req">*</span>
              </label>
              {preview ? (
                <div className="poster-preview">
                  <img src={preview} alt="Poster preview" />
                  <div className="poster-preview-bar">
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => fileRef.current?.click()}>
                      <UploadIcon width="14" height="14" /> Change
                    </button>
                    <button type="button" className="btn btn-quiet btn-sm" onClick={clearPoster}>
                      <CloseIcon width="14" height="14" /> Remove
                    </button>
                  </div>
                </div>
              ) : (
                <div
                  className={`dropzone${dragging ? ' dragging' : ''}`}
                  role="button"
                  tabIndex={0}
                  onClick={() => fileRef.current?.click()}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' || event.key === ' ') fileRef.current?.click();
                  }}
                  onDragOver={(event) => {
                    event.preventDefault();
                    setDragging(true);
                  }}
                  onDragLeave={() => setDragging(false)}
                  onDrop={(event) => {
                    event.preventDefault();
                    setDragging(false);
                    pickFile(event.dataTransfer.files?.[0]);
                  }}
                >
                  <div className="dropzone-icon">
                    <UploadIcon width="26" height="26" />
                  </div>
                  <strong>Click or drop a poster</strong>
                  <span>JPG, JPEG, PNG or WebP · up to 5 MB</span>
                </div>
              )}
              <input
                ref={fileRef}
                type="file"
                accept="image/jpeg,image/jpg,image/png,image/webp"
                hidden
                onChange={(event) => pickFile(event.target.files?.[0])}
              />
              {errors.poster ? <span className="field-error">{errors.poster}</span> : null}
            </div>

            <div className="notice">
              <strong>Security reminder</strong>
              <p style={{ marginTop: 6 }}>
                Poster images are stored on the server and served through the public media route. The private movie URL
                is never included in public API responses.
              </p>
            </div>
          </div>
        </div>

        <div className="form-actions">
          <button type="submit" className="btn btn-primary" disabled={busy}>
            <CheckIcon width="15" height="15" />
            {busy ? 'Saving…' : isEdit ? 'Save changes' : values.status === 'published' ? 'Publish movie' : 'Save draft'}
          </button>
          <button type="button" className="btn btn-ghost" onClick={() => navigate('/admin/movies')} disabled={busy}>
            Cancel
          </button>
        </div>
      </div>
    </form>
  );
}

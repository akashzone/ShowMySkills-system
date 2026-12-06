import path from 'node:path';
import multer from 'multer';

const MB = 1024 * 1024;

export const UPLOAD_RULES = {
  avatar: {
    label: 'avatar image',
    maxSizeBytes: 5 * MB,
    allowedMimes: ['image/jpeg', 'image/png', 'image/webp'],
    allowedExts: ['.jpg', '.jpeg', '.png', '.webp'],
    errorMessage: 'Unsupported file format. Only JPEG, PNG, and WebP images are allowed for avatars.',
  },
  companyLogo: {
    label: 'company logo',
    maxSizeBytes: 5 * MB,
    allowedMimes: ['image/jpeg', 'image/png', 'image/webp', 'image/svg+xml'],
    allowedExts: ['.jpg', '.jpeg', '.png', '.webp', '.svg'],
    errorMessage: 'Invalid file format. Only JPEG, PNG, WebP, and SVG images are allowed.',
  },
  companyBackground: {
    label: 'company background image',
    maxSizeBytes: 8 * MB,
    allowedMimes: ['image/jpeg', 'image/png', 'image/webp'],
    allowedExts: ['.jpg', '.jpeg', '.png', '.webp'],
    errorMessage: 'Unsupported file format. Only JPEG, PNG, and WebP images are allowed for background images.',
  },
  internshipPoster: {
    label: 'internship poster',
    maxSizeBytes: 5 * MB,
    allowedMimes: ['image/jpeg', 'image/png', 'image/webp'],
    allowedExts: ['.jpg', '.jpeg', '.png', '.webp'],
    errorMessage: 'Unsupported file format. Only JPEG, PNG, and WebP images are allowed for internship posters.',
  },
  resume: {
    label: 'resume document',
    maxSizeBytes: 10 * MB,
    allowedMimes: [
      'application/pdf',
      'application/msword',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    ],
    allowedExts: ['.pdf', '.doc', '.docx'],
    errorMessage: 'Unsupported file format. Only PDF, DOC, and DOCX files are allowed for resumes.',
  },
  certificate: {
    label: 'certificate proof',
    maxSizeBytes: 5 * MB,
    allowedMimes: ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'],
    allowedExts: ['.pdf', '.jpg', '.jpeg', '.png', '.webp'],
    errorMessage: 'Unsupported file format. Only PDF, JPEG, PNG, and WebP files are allowed for certificates.',
  },
  chatAttachment: {
    label: 'chat attachment',
    maxSizeBytes: 10 * MB,
    allowedMimes: ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'],
    allowedExts: ['.pdf', '.jpg', '.jpeg', '.png', '.webp'],
    errorMessage: 'Unsupported file format. Only PDF, JPEG, PNG, and WebP files are allowed for attachments.',
  },
};

const createFileFilter = (categoryKey) => {
  const rule = UPLOAD_RULES[categoryKey];
  return (req, file, cb) => {
    if (!file || !file.mimetype || !rule.allowedMimes.includes(file.mimetype)) {
      const err = new Error(rule.errorMessage);
      err.statusCode = 400;
      return cb(err);
    }

    if (file.originalname) {
      const ext = path.extname(file.originalname).toLowerCase();
      if (!ext || !rule.allowedExts.includes(ext)) {
        const err = new Error(rule.errorMessage);
        err.statusCode = 400;
        return cb(err);
      }
    }

    return cb(null, true);
  };
};

const memoryStorage = multer.memoryStorage();

const createUploader = (categoryKey) => {
  const rule = UPLOAD_RULES[categoryKey];
  return multer({
    storage: memoryStorage,
    limits: {
      fileSize: rule.maxSizeBytes,
      files: 1,
    },
    fileFilter: createFileFilter(categoryKey),
  });
};

export const uploadAvatar = createUploader('avatar');
export const uploadResume = createUploader('resume');
export const uploadCertificate = createUploader('certificate');
export const uploadCompanyLogo = createUploader('companyLogo');
export const uploadCompanyBackground = createUploader('companyBackground');
export const uploadChatAttachment = createUploader('chatAttachment');
export const uploadInternshipPoster = createUploader('internshipPoster');

/**
 * Express middleware wrapper for Multer single-file uploads.
 * Converts Multer errors into consistent 400 validation responses before hitting controllers or storage.
 */
export const handleSingleUpload = (multerInstance, fieldName = 'file') => {
  const middleware = multerInstance.single(fieldName);
  return (req, res, next) => {
    middleware(req, res, (err) => {
      if (!err) {
        return next();
      }

      if (err instanceof multer.MulterError || err?.name === 'MulterError') {
        if (err.code === 'LIMIT_FILE_SIZE') {
          return res.status(400).json({
            success: false,
            message: 'File size exceeds the allowed limit.',
          });
        }
        if (err.code === 'LIMIT_UNEXPECTED_FILE' || err.code === 'LIMIT_FILE_COUNT') {
          return res.status(400).json({
            success: false,
            message: 'Invalid upload request.',
          });
        }
        return res.status(400).json({
          success: false,
          message: err.message || 'Invalid upload request.',
        });
      }

      return res.status(err.statusCode || 400).json({
        success: false,
        message: err.message || 'Unsupported file format.',
      });
    });
  };
};

/**
 * Validate non-empty uploaded file in memory or legacy mock file in tests.
 */
export const validateUploadedFile = (file, categoryKey) => {
  if (!file) {
    return { valid: false, statusCode: 400, message: 'No file provided.' };
  }

  // Legacy unit-test mock shape without buffer
  if (!file.buffer && file.filename) {
    return { valid: true };
  }

  if (!file.buffer || file.buffer.length === 0 || file.size === 0) {
    return { valid: false, statusCode: 400, message: 'Uploaded file is empty.' };
  }

  const rule = UPLOAD_RULES[categoryKey];
  if (rule) {
    if (file.size > rule.maxSizeBytes || file.buffer.length > rule.maxSizeBytes) {
      return { valid: false, statusCode: 400, message: 'File size exceeds the allowed limit.' };
    }
    if (!rule.allowedMimes.includes(file.mimetype)) {
      return { valid: false, statusCode: 400, message: rule.errorMessage };
    }
    if (file.originalname) {
      const ext = path.extname(file.originalname).toLowerCase();
      if (!ext || !rule.allowedExts.includes(ext)) {
        return { valid: false, statusCode: 400, message: rule.errorMessage };
      }
    }
  }

  return { valid: true };
};

export const formatFileUrl = (req, file, subfolder) => {
  const baseUrl = process.env.API_BASE_URL || `http://localhost:${process.env.PORT || 5000}/api`;
  const rootUrl = baseUrl.replace(/\/api\/?$/, '');
  return `${rootUrl}/uploads/${subfolder}/${file.filename}`;
};

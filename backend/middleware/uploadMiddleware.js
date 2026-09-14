import multer from 'multer';
import { v2 as cloudinary } from 'cloudinary';
import fs from 'fs';
import path from 'path';

// Configure Multer storage (Memory Storage for Cloudinary streaming or fallback)
const storage = multer.memoryStorage();
export const upload = multer({
  storage,
  limits: { fileSize: 5 * 1024 * 1024 }, // 5MB limit
  fileFilter: (req, file, cb) => {
    if (file.mimetype.startsWith('image/')) {
      cb(null, true);
    } else {
      cb(new Error('Only image files are allowed!'), false);
    }
  },
});

export const handleImageUpload = async (req, res, next) => {
  if (!req.file) {
    return next();
  }

  const cloudName = process.env.CLOUDINARY_CLOUD_NAME;
  const apiKey = process.env.CLOUDINARY_API_KEY;
  const apiSecret = process.env.CLOUDINARY_API_SECRET;

  if (cloudName && apiKey && apiSecret) {
    try {
      cloudinary.config({
        cloud_name: cloudName,
        api_key: apiKey,
        api_secret: apiSecret,
      });

      const base64Str = `data:${req.file.mimetype};base64,${req.file.buffer.toString('base64')}`;
      const uploadRes = await cloudinary.uploader.upload(base64Str, {
        folder: 'sitemaster_photos',
      });
      req.uploadedImageUrl = uploadRes.secure_url;
      return next();
    } catch (err) {
      console.error('Cloudinary Upload Failed, using base64 fallback:', err.message);
    }
  }

  // Fallback: Data URI for quick demo/local environment when Cloudinary keys are not provided
  const base64Str = `data:${req.file.mimetype};base64,${req.file.buffer.toString('base64')}`;
  req.uploadedImageUrl = base64Str;
  next();
};

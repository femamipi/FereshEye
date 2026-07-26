import type { Request, Response, Router } from 'express';
import type {
  DocumentMetadataListResponse,
  DocumentMetadataResponse,
  ImageMetadataListResponse,
  ImageMetadataResponse,
} from '@eagleeye/shared';
import { auditProtectedOperation } from '../auth/audit.js';
import { getSecurityContext } from '../auth/context.js';
import { requirePermission } from '../auth/permissions.js';
import type { SecurityDependencies } from '../app.js';
import { asyncHandler, mutationAudit, parseRequest, propertyIdParamsSchema } from './http.js';
import {
  createDocumentMetadataSchema,
  createImageMetadataSchema,
  documentIdParamsSchema,
  imageIdParamsSchema,
  mediaListQuerySchema,
  updateDocumentMetadataSchema,
  updateImageMetadataSchema,
  type MediaService,
} from './media-service.js';

export function registerMediaRoutes(
  router: Router,
  security: SecurityDependencies,
  service: MediaService,
): void {
  router.get(
    '/properties/:propertyId/images',
    requirePermission('properties:read'),
    auditProtectedOperation(security.auditWriter, {
      action: 'property.images.read',
      resourceType: 'property',
      resourceId: (request) => request.params.propertyId,
    }),
    asyncHandler(async (request: Request, response: Response<ImageMetadataListResponse>) => {
      const { propertyId } = parseRequest(propertyIdParamsSchema, request.params);
      const parsed = parseRequest(mediaListQuerySchema, request.query);
      const limit = parsed.limit ?? 100;
      const context = getSecurityContext(request)!;
      const images = await service.listImages(context.tenantId, propertyId, limit);
      response.status(200).json({ data: images, meta: { limit } });
    }),
  );

  router.post(
    '/properties/:propertyId/images',
    requirePermission('properties:review'),
    auditProtectedOperation(security.auditWriter, {
      action: 'property.image.create',
      resourceType: 'property_image',
      transactionalSuccess: true,
    }),
    asyncHandler(async (request: Request, response: Response<ImageMetadataResponse>) => {
      const { propertyId } = parseRequest(propertyIdParamsSchema, request.params);
      const input = parseRequest(createImageMetadataSchema, request.body);
      const image = await service.createImage(
        propertyId,
        input,
        mutationAudit(request, 'property.image.create', 'property_image'),
      );
      response.status(201).location(`/v1/images/${image.imageId}`).json({ data: image });
    }),
  );

  router.get(
    '/images/:imageId',
    requirePermission('properties:read'),
    auditProtectedOperation(security.auditWriter, {
      action: 'property.image.read',
      resourceType: 'property_image',
      resourceId: (request) => request.params.imageId,
    }),
    asyncHandler(async (request: Request, response: Response<ImageMetadataResponse>) => {
      const { imageId } = parseRequest(imageIdParamsSchema, request.params);
      const context = getSecurityContext(request)!;
      response.status(200).json({ data: await service.getImage(context.tenantId, imageId) });
    }),
  );

  router.patch(
    '/images/:imageId',
    requirePermission('properties:review'),
    auditProtectedOperation(security.auditWriter, {
      action: 'property.image.update',
      resourceType: 'property_image',
      resourceId: (request) => request.params.imageId,
      transactionalSuccess: true,
    }),
    asyncHandler(async (request: Request, response: Response<ImageMetadataResponse>) => {
      const { imageId } = parseRequest(imageIdParamsSchema, request.params);
      const input = parseRequest(updateImageMetadataSchema, request.body);
      const image = await service.updateImage(
        imageId,
        input,
        mutationAudit(request, 'property.image.update', 'property_image', imageId),
      );
      response.status(200).json({ data: image });
    }),
  );

  router.delete(
    '/images/:imageId',
    requirePermission('properties:review'),
    auditProtectedOperation(security.auditWriter, {
      action: 'property.image.delete',
      resourceType: 'property_image',
      resourceId: (request) => request.params.imageId,
      transactionalSuccess: true,
    }),
    asyncHandler(async (request: Request, response: Response) => {
      const { imageId } = parseRequest(imageIdParamsSchema, request.params);
      await service.deleteImage(
        imageId,
        mutationAudit(request, 'property.image.delete', 'property_image', imageId),
      );
      response.status(204).end();
    }),
  );

  router.get(
    '/properties/:propertyId/documents',
    requirePermission('properties:read'),
    auditProtectedOperation(security.auditWriter, {
      action: 'property.documents.read',
      resourceType: 'property',
      resourceId: (request) => request.params.propertyId,
    }),
    asyncHandler(async (request: Request, response: Response<DocumentMetadataListResponse>) => {
      const { propertyId } = parseRequest(propertyIdParamsSchema, request.params);
      const parsed = parseRequest(mediaListQuerySchema, request.query);
      const limit = parsed.limit ?? 100;
      const context = getSecurityContext(request)!;
      const documents = await service.listDocuments(context.tenantId, propertyId, limit);
      response.status(200).json({ data: documents, meta: { limit } });
    }),
  );

  router.post(
    '/properties/:propertyId/documents',
    requirePermission('properties:review'),
    auditProtectedOperation(security.auditWriter, {
      action: 'property.document.create',
      resourceType: 'property_document',
      transactionalSuccess: true,
    }),
    asyncHandler(async (request: Request, response: Response<DocumentMetadataResponse>) => {
      const { propertyId } = parseRequest(propertyIdParamsSchema, request.params);
      const input = parseRequest(createDocumentMetadataSchema, request.body);
      const document = await service.createDocument(
        propertyId,
        input,
        mutationAudit(request, 'property.document.create', 'property_document'),
      );
      response
        .status(201)
        .location(`/v1/documents/${document.documentId}`)
        .json({ data: document });
    }),
  );

  router.get(
    '/documents/:documentId',
    requirePermission('properties:read'),
    auditProtectedOperation(security.auditWriter, {
      action: 'property.document.read',
      resourceType: 'property_document',
      resourceId: (request) => request.params.documentId,
    }),
    asyncHandler(async (request: Request, response: Response<DocumentMetadataResponse>) => {
      const { documentId } = parseRequest(documentIdParamsSchema, request.params);
      const context = getSecurityContext(request)!;
      response.status(200).json({ data: await service.getDocument(context.tenantId, documentId) });
    }),
  );

  router.patch(
    '/documents/:documentId',
    requirePermission('properties:review'),
    auditProtectedOperation(security.auditWriter, {
      action: 'property.document.update',
      resourceType: 'property_document',
      resourceId: (request) => request.params.documentId,
      transactionalSuccess: true,
    }),
    asyncHandler(async (request: Request, response: Response<DocumentMetadataResponse>) => {
      const { documentId } = parseRequest(documentIdParamsSchema, request.params);
      const input = parseRequest(updateDocumentMetadataSchema, request.body);
      const document = await service.updateDocument(
        documentId,
        input,
        mutationAudit(request, 'property.document.update', 'property_document', documentId),
      );
      response.status(200).json({ data: document });
    }),
  );

  router.delete(
    '/documents/:documentId',
    requirePermission('properties:review'),
    auditProtectedOperation(security.auditWriter, {
      action: 'property.document.delete',
      resourceType: 'property_document',
      resourceId: (request) => request.params.documentId,
      transactionalSuccess: true,
    }),
    asyncHandler(async (request: Request, response: Response) => {
      const { documentId } = parseRequest(documentIdParamsSchema, request.params);
      await service.deleteDocument(
        documentId,
        mutationAudit(request, 'property.document.delete', 'property_document', documentId),
      );
      response.status(204).end();
    }),
  );
}

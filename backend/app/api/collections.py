"""Collections API endpoints for manual document organization."""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session, joinedload

from app.database.session import get_db
from app.models.entities import Collection, CollectionDocument, Document, DocumentTag
from app.schemas.schemas import CollectionCreate, CollectionOut, CollectionUpdate
from app.services.ingestion import serialize_document

router = APIRouter(prefix="/api/collections", tags=["Collections"])


def _serialize_collection(col: Collection) -> CollectionOut:
    docs = [serialize_document(link.document) for link in col.document_links if link.document is not None]
    return CollectionOut(
        id=col.id,
        name=col.name,
        description=col.description,
        color=col.color,
        created_at=col.created_at,
        document_count=len(docs),
        documents=docs,
    )


def _load_collection(db: Session, collection_id: int) -> Collection | None:
    return (
        db.query(Collection)
        .options(
            joinedload(Collection.document_links)
            .joinedload(CollectionDocument.document)
            .joinedload(Document.tag_links)
            .joinedload(DocumentTag.tag),
            joinedload(Collection.document_links)
            .joinedload(CollectionDocument.document)
            .joinedload(Document.collection_links)
            .joinedload(CollectionDocument.collection),
        )
        .filter(Collection.id == collection_id)
        .first()
    )


@router.post("", response_model=CollectionOut, status_code=status.HTTP_201_CREATED)
def create_collection(payload: CollectionCreate, db: Session = Depends(get_db)) -> CollectionOut:
    """Create a new manual collection."""
    name = payload.name.strip()
    existing = db.query(Collection).filter(Collection.name == name).first()
    if existing:
        raise HTTPException(status_code=409, detail=f"Collection '{name}' already exists.")

    col = Collection(name=name, description=payload.description.strip(), color=payload.color.strip() or "indigo")
    db.add(col)
    db.commit()
    loaded = _load_collection(db, col.id) or col
    return _serialize_collection(loaded)


@router.get("", response_model=list[CollectionOut])
def list_collections(db: Session = Depends(get_db)) -> list[CollectionOut]:
    """List all user collections with document counts and members."""
    cols = (
        db.query(Collection)
        .options(
            joinedload(Collection.document_links)
            .joinedload(CollectionDocument.document)
            .joinedload(Document.tag_links)
            .joinedload(DocumentTag.tag),
            joinedload(Collection.document_links)
            .joinedload(CollectionDocument.document)
            .joinedload(Document.collection_links)
            .joinedload(CollectionDocument.collection),
        )
        .order_by(Collection.created_at.desc())
        .all()
    )
    return [_serialize_collection(c) for c in cols]


@router.get("/{collection_id}", response_model=CollectionOut)
def get_collection(collection_id: int, db: Session = Depends(get_db)) -> CollectionOut:
    """Get a single collection and its documents."""
    col = _load_collection(db, collection_id)
    if not col:
        raise HTTPException(status_code=404, detail="Collection not found.")
    return _serialize_collection(col)


@router.put("/{collection_id}", response_model=CollectionOut)
def update_collection(
    collection_id: int,
    payload: CollectionUpdate,
    db: Session = Depends(get_db),
) -> CollectionOut:
    """Rename or update collection description/color."""
    col = db.query(Collection).filter(Collection.id == collection_id).first()
    if not col:
        raise HTTPException(status_code=404, detail="Collection not found.")

    if payload.name is not None:
        new_name = payload.name.strip()
        dup = db.query(Collection).filter(Collection.name == new_name, Collection.id != collection_id).first()
        if dup:
            raise HTTPException(status_code=409, detail=f"Collection '{new_name}' already exists.")
        col.name = new_name
    if payload.description is not None:
        col.description = payload.description.strip()
    if payload.color is not None:
        col.color = payload.color.strip() or col.color

    db.commit()
    loaded = _load_collection(db, collection_id) or col
    return _serialize_collection(loaded)


@router.delete("/{collection_id}")
def delete_collection(collection_id: int, db: Session = Depends(get_db)) -> dict[str, object]:
    """Delete a collection without deleting the underlying documents."""
    col = db.query(Collection).filter(Collection.id == collection_id).first()
    if not col:
        raise HTTPException(status_code=404, detail="Collection not found.")
    db.delete(col)
    db.commit()
    return {"deleted": True, "collection_id": collection_id}


@router.post("/{collection_id}/documents/{document_id}", response_model=CollectionOut)
def add_document_to_collection(
    collection_id: int,
    document_id: int,
    db: Session = Depends(get_db),
) -> CollectionOut:
    """Assign an existing document to a collection."""
    col = db.query(Collection).filter(Collection.id == collection_id).first()
    if not col:
        raise HTTPException(status_code=404, detail="Collection not found.")
    doc = db.query(Document).filter(Document.id == document_id).first()
    if not doc:
        raise HTTPException(status_code=404, detail="Document not found.")

    link = (
        db.query(CollectionDocument)
        .filter(
            CollectionDocument.collection_id == collection_id,
            CollectionDocument.document_id == document_id,
        )
        .first()
    )
    if not link:
        db.add(CollectionDocument(collection_id=collection_id, document_id=document_id))
        db.commit()

    loaded = _load_collection(db, collection_id) or col
    return _serialize_collection(loaded)


@router.delete("/{collection_id}/documents/{document_id}", response_model=CollectionOut)
def remove_document_from_collection(
    collection_id: int,
    document_id: int,
    db: Session = Depends(get_db),
) -> CollectionOut:
    """Remove a document from a collection without deleting the document."""
    link = (
        db.query(CollectionDocument)
        .filter(
            CollectionDocument.collection_id == collection_id,
            CollectionDocument.document_id == document_id,
        )
        .first()
    )
    if link:
        db.delete(link)
        db.commit()

    loaded = _load_collection(db, collection_id)
    if not loaded:
        raise HTTPException(status_code=404, detail="Collection not found.")
    return _serialize_collection(loaded)

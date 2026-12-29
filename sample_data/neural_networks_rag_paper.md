# Deep Learning and Transformer Neural Networks Research Notes

Deep neural networks learn hierarchical representations directly from raw inputs through stacked nonlinear transformations trained with backpropagation and stochastic gradient descent (AdamW).

## Neural Network Architectures
1. Multilayer Perceptrons (MLPs): Fully connected dense layers suited for tabular features and classification heads.
2. Convolutional Neural Networks (CNNs): Weight-shared spatial filters capturing local features in computer vision and medical imaging.
3. Recurrent Neural Networks (LSTM/GRU): Sequential hidden states superseded in many NLP pipelines by attention mechanisms.
4. Transformers: Self-attention layers compute pairwise contextual interactions across all sequence tokens in parallel.

## Sentence Embeddings & Semantic Representation
Pretrained encoder transformers such as MiniLM and BERT map variable-length text passages into fixed-dimensional dense vectors (for example, 384 dimensions in all-MiniLM-L6-v2). Using Siamese bi-encoder fine-tuning with contrastive loss, Sentence Transformers ensure semantically equivalent sentences cluster closely under cosine similarity.

## Retrieval-Augmented Generation (RAG)
RAG mitigates large language model hallucinations and stale parametric memory by indexing chunked domain documents in a vector database (such as ChromaDB or FAISS) and injecting top-k retrieved excerpts into the prompt context before generation. Compared to pure keyword BM25 matching, dense vector retrieval captures paraphrases and conceptual similarity.

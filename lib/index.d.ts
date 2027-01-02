/// <reference types="node" />
import { GenerateOptions, LlmAdapter, LlmModelInfo, LlmResolvedModelInfo, RequestMessage, StreamChunk } from "@deepseek-ai/dsh-llm";
import { PiAiAdapterOptions } from "@deepseek-ai/dsh-llm-pi-ai";
import { Context } from "@deepseek-ai/cordis";
import { URL as URL$1, URLSearchParams as URLSearchParams$1 } from "url";
import { Duplex, Readable, Writable } from "stream";
import { EventEmitter } from "events";
import { Blob as Blob$1 } from "buffer";
import { ConnectionOptions, TLSSocket } from "tls";
import { IpcNetConnectOpts, Socket, TcpNetConnectOpts } from "net";
//#region node_modules/.pnpm/undici-types@6.21.0/node_modules/undici-types/header.d.ts
/**
 * The header type declaration of `undici`.
 */
type IncomingHttpHeaders = Record<string, string | string[] | undefined>;
//#endregion
//#region node_modules/.pnpm/undici-types@6.21.0/node_modules/undici-types/readable.d.ts
declare class BodyReadable extends Readable {
  constructor(resume?: (this: Readable, size: number) => void | null, abort?: () => void | null, contentType?: string);
  /** Consumes and returns the body as a string
   *  https://fetch.spec.whatwg.org/#dom-body-text
   */
  text(): Promise<string>;
  /** Consumes and returns the body as a JavaScript Object
   *  https://fetch.spec.whatwg.org/#dom-body-json
   */
  json(): Promise<unknown>;
  /** Consumes and returns the body as a Blob
   *  https://fetch.spec.whatwg.org/#dom-body-blob
   */
  blob(): Promise<Blob$1>;
  /** Consumes and returns the body as an Uint8Array
   *  https://fetch.spec.whatwg.org/#dom-body-bytes
   */
  bytes(): Promise<Uint8Array>;
  /** Consumes and returns the body as an ArrayBuffer
   *  https://fetch.spec.whatwg.org/#dom-body-arraybuffer
   */
  arrayBuffer(): Promise<ArrayBuffer>;
  /** Not implemented
   *
   *  https://fetch.spec.whatwg.org/#dom-body-formdata
   */
  formData(): Promise<never>;
  /** Returns true if the body is not null and the body has been consumed
   *
   *  Otherwise, returns false
   *
   * https://fetch.spec.whatwg.org/#dom-body-bodyused
   */
  readonly bodyUsed: boolean;
  /**
   * If body is null, it should return null as the body
   *
   *  If body is not null, should return the body as a ReadableStream
   *
   *  https://fetch.spec.whatwg.org/#dom-body-body
   */
  readonly body: never | undefined;
  /** Dumps the response body by reading `limit` number of bytes.
   * @param opts.limit Number of bytes to read (optional) - Default: 262144
   */
  dump(opts?: {
    limit: number;
  }): Promise<void>;
}
//#endregion
//#region node_modules/.pnpm/undici-types@6.21.0/node_modules/undici-types/file.d.ts
interface BlobPropertyBag {
  type?: string;
  endings?: 'native' | 'transparent';
}
interface FilePropertyBag extends BlobPropertyBag {
  /**
   * The last modified date of the file as the number of milliseconds since the Unix epoch (January 1, 1970 at midnight). Files without a known last modified date return the current date.
   */
  lastModified?: number;
}
declare class File$1 extends Blob$1 {
  /**
   * Creates a new File instance.
   *
   * @param fileBits An `Array` strings, or [`ArrayBuffer`](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/ArrayBuffer), [`ArrayBufferView`](https://developer.mozilla.org/en-US/docs/Web/API/ArrayBufferView), [`Blob`](https://developer.mozilla.org/en-US/docs/Web/API/Blob) objects, or a mix of any of such objects, that will be put inside the [`File`](https://developer.mozilla.org/en-US/docs/Web/API/File).
   * @param fileName The name of the file.
   * @param options An options object containing optional attributes for the file.
   */
  constructor(fileBits: ReadonlyArray<string | NodeJS.ArrayBufferView | Blob$1>, fileName: string, options?: FilePropertyBag);
  /**
   * Name of the file referenced by the File object.
   */
  readonly name: string;
  /**
   * The last modified date of the file as the number of milliseconds since the Unix epoch (January 1, 1970 at midnight). Files without a known last modified date return the current date.
   */
  readonly lastModified: number;
  readonly [Symbol.toStringTag]: string;
}
//#endregion
//#region node_modules/.pnpm/undici-types@6.21.0/node_modules/undici-types/fetch.d.ts
type BodyInit = ArrayBuffer | AsyncIterable<Uint8Array> | Blob$1 | FormData$1 | Iterable<Uint8Array> | NodeJS.ArrayBufferView | URLSearchParams$1 | null | string;
interface SpecIterator<T, TReturn = any, TNext = undefined> {
  next(...args: [] | [TNext]): IteratorResult<T, TReturn>;
}
interface SpecIterableIterator<T> extends SpecIterator<T> {
  [Symbol.iterator](): SpecIterableIterator<T>;
}
interface SpecIterable<T> {
  [Symbol.iterator](): SpecIterator<T>;
}
type HeadersInit$1 = string[][] | Record<string, string | ReadonlyArray<string>> | Headers$1;
declare class Headers$1 implements SpecIterable<[string, string]> {
  constructor(init?: HeadersInit$1);
  readonly append: (name: string, value: string) => void;
  readonly delete: (name: string) => void;
  readonly get: (name: string) => string | null;
  readonly has: (name: string) => boolean;
  readonly set: (name: string, value: string) => void;
  readonly getSetCookie: () => string[];
  readonly forEach: (callbackfn: (value: string, key: string, iterable: Headers$1) => void, thisArg?: unknown) => void;
  readonly keys: () => SpecIterableIterator<string>;
  readonly values: () => SpecIterableIterator<string>;
  readonly entries: () => SpecIterableIterator<[string, string]>;
  readonly [Symbol.iterator]: () => SpecIterableIterator<[string, string]>;
}
//#endregion
//#region node_modules/.pnpm/undici-types@6.21.0/node_modules/undici-types/formdata.d.ts
/**
 * A `string` or `File` that represents a single value from a set of `FormData` key-value pairs.
 */
declare type FormDataEntryValue = string | File$1;
/**
 * Provides a way to easily construct a set of key/value pairs representing form fields and their values, which can then be easily sent using fetch().
 */
declare class FormData$1 {
  /**
   * Appends a new value onto an existing key inside a FormData object,
   * or adds the key if it does not already exist.
   *
   * The difference between `set()` and `append()` is that if the specified key already exists, `set()` will overwrite all existing values with the new one, whereas `append()` will append the new value onto the end of the existing set of values.
   *
   * @param name The name of the field whose data is contained in `value`.
   * @param value The field's value. This can be [`Blob`](https://developer.mozilla.org/en-US/docs/Web/API/Blob)
    or [`File`](https://developer.mozilla.org/en-US/docs/Web/API/File). If none of these are specified the value is converted to a string.
   * @param fileName The filename reported to the server, when a Blob or File is passed as the second parameter. The default filename for Blob objects is "blob". The default filename for File objects is the file's filename.
   */
  append(name: string, value: unknown, fileName?: string): void;
  /**
   * Set a new value for an existing key inside FormData,
   * or add the new field if it does not already exist.
   *
   * @param name The name of the field whose data is contained in `value`.
   * @param value The field's value. This can be [`Blob`](https://developer.mozilla.org/en-US/docs/Web/API/Blob)
    or [`File`](https://developer.mozilla.org/en-US/docs/Web/API/File). If none of these are specified the value is converted to a string.
   * @param fileName The filename reported to the server, when a Blob or File is passed as the second parameter. The default filename for Blob objects is "blob". The default filename for File objects is the file's filename.
   *
   */
  set(name: string, value: unknown, fileName?: string): void;
  /**
   * Returns the first value associated with a given key from within a `FormData` object.
   * If you expect multiple values and want all of them, use the `getAll()` method instead.
   *
   * @param {string} name A name of the value you want to retrieve.
   *
   * @returns A `FormDataEntryValue` containing the value. If the key doesn't exist, the method returns null.
   */
  get(name: string): FormDataEntryValue | null;
  /**
   * Returns all the values associated with a given key from within a `FormData` object.
   *
   * @param {string} name A name of the value you want to retrieve.
   *
   * @returns An array of `FormDataEntryValue` whose key matches the value passed in the `name` parameter. If the key doesn't exist, the method returns an empty list.
   */
  getAll(name: string): FormDataEntryValue[];
  /**
   * Returns a boolean stating whether a `FormData` object contains a certain key.
   *
   * @param name A string representing the name of the key you want to test for.
   *
   * @return A boolean value.
   */
  has(name: string): boolean;
  /**
   * Deletes a key and its value(s) from a `FormData` object.
   *
   * @param name The name of the key you want to delete.
   */
  delete(name: string): void;
  /**
   * Executes given callback function for each field of the FormData instance
   */
  forEach: (callbackfn: (value: FormDataEntryValue, key: string, iterable: FormData$1) => void, thisArg?: unknown) => void;
  /**
   * Returns an [`iterator`](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Iteration_protocols) allowing to go through all keys contained in this `FormData` object.
   * Each key is a `string`.
   */
  keys: () => SpecIterableIterator<string>;
  /**
   * Returns an [`iterator`](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Iteration_protocols) allowing to go through all values contained in this object `FormData` object.
   * Each value is a [`FormDataValue`](https://developer.mozilla.org/en-US/docs/Web/API/FormDataEntryValue).
   */
  values: () => SpecIterableIterator<FormDataEntryValue>;
  /**
   * Returns an [`iterator`](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Iteration_protocols) allowing to go through the `FormData` key/value pairs.
   * The key of each pair is a string; the value is a [`FormDataValue`](https://developer.mozilla.org/en-US/docs/Web/API/FormDataEntryValue).
   */
  entries: () => SpecIterableIterator<[string, FormDataEntryValue]>;
  /**
   * An alias for FormData#entries()
   */
  [Symbol.iterator]: () => SpecIterableIterator<[string, FormDataEntryValue]>;
  readonly [Symbol.toStringTag]: string;
}
//#endregion
//#region node_modules/.pnpm/undici-types@6.21.0/node_modules/undici-types/connector.d.ts
declare function buildConnector(options?: buildConnector.BuildOptions): buildConnector.connector;
declare namespace buildConnector {
  export type BuildOptions = (ConnectionOptions | TcpNetConnectOpts | IpcNetConnectOpts) & {
    allowH2?: boolean;
    maxCachedSessions?: number | null;
    socketPath?: string | null;
    timeout?: number | null;
    port?: number;
    keepAlive?: boolean | null;
    keepAliveInitialDelay?: number | null;
  };
  export interface Options {
    hostname: string;
    host?: string;
    protocol: string;
    port: string;
    servername?: string;
    localAddress?: string | null;
    httpSocket?: Socket;
  }
  export type Callback = (...args: CallbackArgs) => void;
  type CallbackArgs = [null, Socket | TLSSocket] | [Error, null];
  export interface connector {
    (options: buildConnector.Options, callback: buildConnector.Callback): void;
  }
}
//#endregion
//#region node_modules/.pnpm/undici-types@6.21.0/node_modules/undici-types/client.d.ts
type ClientConnectOptions = Omit<Dispatcher.ConnectOptions, "origin">;
/**
 * A basic HTTP/1.1 client, mapped on top a single TCP/TLS connection. Pipelining is disabled by default.
 */
declare class Client extends Dispatcher {
  constructor(url: string | URL$1, options?: Client.Options);
  /** Property to get and set the pipelining factor. */
  pipelining: number;
  /** `true` after `client.close()` has been called. */
  closed: boolean;
  /** `true` after `client.destroyed()` has been called or `client.close()` has been called and the client shutdown has completed. */
  destroyed: boolean;
  // Override dispatcher APIs.
  override connect(options: ClientConnectOptions): Promise<Dispatcher.ConnectData>;
  override connect(options: ClientConnectOptions, callback: (err: Error | null, data: Dispatcher.ConnectData) => void): void;
}
declare namespace Client {
  export interface OptionsInterceptors {
    Client: readonly Dispatcher.DispatchInterceptor[];
  }
  export interface Options {
    /** TODO */
    interceptors?: OptionsInterceptors;
    /** The maximum length of request headers in bytes. Default: Node.js' `--max-http-header-size` or `16384` (16KiB). */
    maxHeaderSize?: number;
    /** The amount of time, in milliseconds, the parser will wait to receive the complete HTTP headers (Node 14 and above only). Default: `300e3` milliseconds (300s). */
    headersTimeout?: number;
    /** @deprecated unsupported socketTimeout, use headersTimeout & bodyTimeout instead */
    socketTimeout?: never;
    /** @deprecated unsupported requestTimeout, use headersTimeout & bodyTimeout instead */
    requestTimeout?: never;
    /** TODO */
    connectTimeout?: number;
    /** The timeout after which a request will time out, in milliseconds. Monitors time between receiving body data. Use `0` to disable it entirely. Default: `300e3` milliseconds (300s). */
    bodyTimeout?: number;
    /** @deprecated unsupported idleTimeout, use keepAliveTimeout instead */
    idleTimeout?: never;
    /** @deprecated unsupported keepAlive, use pipelining=0 instead */
    keepAlive?: never;
    /** the timeout, in milliseconds, after which a socket without active requests will time out. Monitors time between activity on a connected socket. This value may be overridden by *keep-alive* hints from the server. Default: `4e3` milliseconds (4s). */
    keepAliveTimeout?: number;
    /** @deprecated unsupported maxKeepAliveTimeout, use keepAliveMaxTimeout instead */
    maxKeepAliveTimeout?: never;
    /** the maximum allowed `idleTimeout`, in milliseconds, when overridden by *keep-alive* hints from the server. Default: `600e3` milliseconds (10min). */
    keepAliveMaxTimeout?: number;
    /** A number of milliseconds subtracted from server *keep-alive* hints when overriding `idleTimeout` to account for timing inaccuracies caused by e.g. transport latency. Default: `1e3` milliseconds (1s). */
    keepAliveTimeoutThreshold?: number;
    /** TODO */
    socketPath?: string;
    /** The amount of concurrent requests to be sent over the single TCP/TLS connection according to [RFC7230](https://tools.ietf.org/html/rfc7230#section-6.3.2). Default: `1`. */
    pipelining?: number;
    /** @deprecated use the connect option instead */
    tls?: never;
    /** If `true`, an error is thrown when the request content-length header doesn't match the length of the request body. Default: `true`. */
    strictContentLength?: boolean;
    /** TODO */
    maxCachedSessions?: number;
    /** TODO */
    maxRedirections?: number;
    /** TODO */
    connect?: buildConnector.BuildOptions | buildConnector.connector;
    /** TODO */
    maxRequestsPerClient?: number;
    /** TODO */
    localAddress?: string;
    /** Max response body size in bytes, -1 is disabled */
    maxResponseSize?: number;
    /** Enables a family autodetection algorithm that loosely implements section 5 of RFC 8305. */
    autoSelectFamily?: boolean;
    /** The amount of time in milliseconds to wait for a connection attempt to finish before trying the next address when using the `autoSelectFamily` option. */
    autoSelectFamilyAttemptTimeout?: number;
    /**
     * @description Enables support for H2 if the server has assigned bigger priority to it through ALPN negotiation.
     * @default false
     */
    allowH2?: boolean;
    /**
     * @description Dictates the maximum number of concurrent streams for a single H2 session. It can be overridden by a SETTINGS remote frame.
     * @default 100
     */
    maxConcurrentStreams?: number;
  }
  export interface SocketInfo {
    localAddress?: string;
    localPort?: number;
    remoteAddress?: string;
    remotePort?: number;
    remoteFamily?: string;
    timeout?: number;
    bytesWritten?: number;
    bytesRead?: number;
  }
}
//#endregion
//#region node_modules/.pnpm/undici-types@6.21.0/node_modules/undici-types/errors.d.ts
declare namespace Errors {
  export class UndiciError extends Error {
    name: string;
    code: string;
  }
  /** Connect timeout error. */
  export class ConnectTimeoutError extends UndiciError {
    name: 'ConnectTimeoutError';
    code: 'UND_ERR_CONNECT_TIMEOUT';
  }
  /** A header exceeds the `headersTimeout` option. */
  export class HeadersTimeoutError extends UndiciError {
    name: 'HeadersTimeoutError';
    code: 'UND_ERR_HEADERS_TIMEOUT';
  }
  /** Headers overflow error. */
  export class HeadersOverflowError extends UndiciError {
    name: 'HeadersOverflowError';
    code: 'UND_ERR_HEADERS_OVERFLOW';
  }
  /** A body exceeds the `bodyTimeout` option. */
  export class BodyTimeoutError extends UndiciError {
    name: 'BodyTimeoutError';
    code: 'UND_ERR_BODY_TIMEOUT';
  }
  export class ResponseStatusCodeError extends UndiciError {
    constructor(message?: string, statusCode?: number, headers?: IncomingHttpHeaders | string[] | null, body?: null | Record<string, any> | string);
    name: 'ResponseStatusCodeError';
    code: 'UND_ERR_RESPONSE_STATUS_CODE';
    body: null | Record<string, any> | string;
    status: number;
    statusCode: number;
    headers: IncomingHttpHeaders | string[] | null;
  }
  /** Passed an invalid argument. */
  export class InvalidArgumentError extends UndiciError {
    name: 'InvalidArgumentError';
    code: 'UND_ERR_INVALID_ARG';
  }
  /** Returned an invalid value. */
  export class InvalidReturnValueError extends UndiciError {
    name: 'InvalidReturnValueError';
    code: 'UND_ERR_INVALID_RETURN_VALUE';
  }
  /** The request has been aborted by the user. */
  export class RequestAbortedError extends UndiciError {
    name: 'AbortError';
    code: 'UND_ERR_ABORTED';
  }
  /** Expected error with reason. */
  export class InformationalError extends UndiciError {
    name: 'InformationalError';
    code: 'UND_ERR_INFO';
  }
  /** Request body length does not match content-length header. */
  export class RequestContentLengthMismatchError extends UndiciError {
    name: 'RequestContentLengthMismatchError';
    code: 'UND_ERR_REQ_CONTENT_LENGTH_MISMATCH';
  }
  /** Response body length does not match content-length header. */
  export class ResponseContentLengthMismatchError extends UndiciError {
    name: 'ResponseContentLengthMismatchError';
    code: 'UND_ERR_RES_CONTENT_LENGTH_MISMATCH';
  }
  /** Trying to use a destroyed client. */
  export class ClientDestroyedError extends UndiciError {
    name: 'ClientDestroyedError';
    code: 'UND_ERR_DESTROYED';
  }
  /** Trying to use a closed client. */
  export class ClientClosedError extends UndiciError {
    name: 'ClientClosedError';
    code: 'UND_ERR_CLOSED';
  }
  /** There is an error with the socket. */
  export class SocketError extends UndiciError {
    name: 'SocketError';
    code: 'UND_ERR_SOCKET';
    socket: Client.SocketInfo | null;
  }
  /** Encountered unsupported functionality. */
  export class NotSupportedError extends UndiciError {
    name: 'NotSupportedError';
    code: 'UND_ERR_NOT_SUPPORTED';
  }
  /** No upstream has been added to the BalancedPool. */
  export class BalancedPoolMissingUpstreamError extends UndiciError {
    name: 'MissingUpstreamError';
    code: 'UND_ERR_BPL_MISSING_UPSTREAM';
  }
  export class HTTPParserError extends UndiciError {
    name: 'HTTPParserError';
    code: string;
  }
  /** The response exceed the length allowed. */
  export class ResponseExceededMaxSizeError extends UndiciError {
    name: 'ResponseExceededMaxSizeError';
    code: 'UND_ERR_RES_EXCEEDED_MAX_SIZE';
  }
  export class RequestRetryError extends UndiciError {
    constructor(message: string, statusCode: number, headers?: IncomingHttpHeaders | string[] | null, body?: null | Record<string, any> | string);
    name: 'RequestRetryError';
    code: 'UND_ERR_REQ_RETRY';
    statusCode: number;
    data: {
      count: number;
    };
    headers: Record<string, string | string[]>;
  }
  export class SecureProxyConnectionError extends UndiciError {
    name: 'SecureProxyConnectionError';
    code: 'UND_ERR_PRX_TLS';
  }
}
//#endregion
//#region node_modules/.pnpm/undici-types@6.21.0/node_modules/undici-types/dispatcher.d.ts
type AbortSignal$1 = unknown;
/** Dispatcher is the core API used to dispatch requests. */
declare class Dispatcher extends EventEmitter {
  /** Dispatches a request. This API is expected to evolve through semver-major versions and is less stable than the preceding higher level APIs. It is primarily intended for library developers who implement higher level APIs on top of this. */
  dispatch(options: Dispatcher.DispatchOptions, handler: Dispatcher.DispatchHandlers): boolean;
  /** Starts two-way communications with the requested resource. */
  connect(options: Dispatcher.ConnectOptions): Promise<Dispatcher.ConnectData>;
  connect(options: Dispatcher.ConnectOptions, callback: (err: Error | null, data: Dispatcher.ConnectData) => void): void;
  /** Compose a chain of dispatchers */
  compose(dispatchers: Dispatcher.DispatcherComposeInterceptor[]): Dispatcher.ComposedDispatcher;
  compose(...dispatchers: Dispatcher.DispatcherComposeInterceptor[]): Dispatcher.ComposedDispatcher;
  /** Performs an HTTP request. */
  request(options: Dispatcher.RequestOptions): Promise<Dispatcher.ResponseData>;
  request(options: Dispatcher.RequestOptions, callback: (err: Error | null, data: Dispatcher.ResponseData) => void): void;
  /** For easy use with `stream.pipeline`. */
  pipeline(options: Dispatcher.PipelineOptions, handler: Dispatcher.PipelineHandler): Duplex;
  /** A faster version of `Dispatcher.request`. */
  stream(options: Dispatcher.RequestOptions, factory: Dispatcher.StreamFactory): Promise<Dispatcher.StreamData>;
  stream(options: Dispatcher.RequestOptions, factory: Dispatcher.StreamFactory, callback: (err: Error | null, data: Dispatcher.StreamData) => void): void;
  /** Upgrade to a different protocol. */
  upgrade(options: Dispatcher.UpgradeOptions): Promise<Dispatcher.UpgradeData>;
  upgrade(options: Dispatcher.UpgradeOptions, callback: (err: Error | null, data: Dispatcher.UpgradeData) => void): void;
  /** Closes the client and gracefully waits for enqueued requests to complete before invoking the callback (or returning a promise if no callback is provided). */
  close(): Promise<void>;
  close(callback: () => void): void;
  /** Destroy the client abruptly with the given err. All the pending and running requests will be asynchronously aborted and error. Waits until socket is closed before invoking the callback (or returning a promise if no callback is provided). Since this operation is asynchronously dispatched there might still be some progress on dispatched requests. */
  destroy(): Promise<void>;
  destroy(err: Error | null): Promise<void>;
  destroy(callback: () => void): void;
  destroy(err: Error | null, callback: () => void): void;
  on(eventName: 'connect', callback: (origin: URL$1, targets: readonly Dispatcher[]) => void): this;
  on(eventName: 'disconnect', callback: (origin: URL$1, targets: readonly Dispatcher[], error: Errors.UndiciError) => void): this;
  on(eventName: 'connectionError', callback: (origin: URL$1, targets: readonly Dispatcher[], error: Errors.UndiciError) => void): this;
  on(eventName: 'drain', callback: (origin: URL$1) => void): this;
  once(eventName: 'connect', callback: (origin: URL$1, targets: readonly Dispatcher[]) => void): this;
  once(eventName: 'disconnect', callback: (origin: URL$1, targets: readonly Dispatcher[], error: Errors.UndiciError) => void): this;
  once(eventName: 'connectionError', callback: (origin: URL$1, targets: readonly Dispatcher[], error: Errors.UndiciError) => void): this;
  once(eventName: 'drain', callback: (origin: URL$1) => void): this;
  off(eventName: 'connect', callback: (origin: URL$1, targets: readonly Dispatcher[]) => void): this;
  off(eventName: 'disconnect', callback: (origin: URL$1, targets: readonly Dispatcher[], error: Errors.UndiciError) => void): this;
  off(eventName: 'connectionError', callback: (origin: URL$1, targets: readonly Dispatcher[], error: Errors.UndiciError) => void): this;
  off(eventName: 'drain', callback: (origin: URL$1) => void): this;
  addListener(eventName: 'connect', callback: (origin: URL$1, targets: readonly Dispatcher[]) => void): this;
  addListener(eventName: 'disconnect', callback: (origin: URL$1, targets: readonly Dispatcher[], error: Errors.UndiciError) => void): this;
  addListener(eventName: 'connectionError', callback: (origin: URL$1, targets: readonly Dispatcher[], error: Errors.UndiciError) => void): this;
  addListener(eventName: 'drain', callback: (origin: URL$1) => void): this;
  removeListener(eventName: 'connect', callback: (origin: URL$1, targets: readonly Dispatcher[]) => void): this;
  removeListener(eventName: 'disconnect', callback: (origin: URL$1, targets: readonly Dispatcher[], error: Errors.UndiciError) => void): this;
  removeListener(eventName: 'connectionError', callback: (origin: URL$1, targets: readonly Dispatcher[], error: Errors.UndiciError) => void): this;
  removeListener(eventName: 'drain', callback: (origin: URL$1) => void): this;
  prependListener(eventName: 'connect', callback: (origin: URL$1, targets: readonly Dispatcher[]) => void): this;
  prependListener(eventName: 'disconnect', callback: (origin: URL$1, targets: readonly Dispatcher[], error: Errors.UndiciError) => void): this;
  prependListener(eventName: 'connectionError', callback: (origin: URL$1, targets: readonly Dispatcher[], error: Errors.UndiciError) => void): this;
  prependListener(eventName: 'drain', callback: (origin: URL$1) => void): this;
  prependOnceListener(eventName: 'connect', callback: (origin: URL$1, targets: readonly Dispatcher[]) => void): this;
  prependOnceListener(eventName: 'disconnect', callback: (origin: URL$1, targets: readonly Dispatcher[], error: Errors.UndiciError) => void): this;
  prependOnceListener(eventName: 'connectionError', callback: (origin: URL$1, targets: readonly Dispatcher[], error: Errors.UndiciError) => void): this;
  prependOnceListener(eventName: 'drain', callback: (origin: URL$1) => void): this;
  listeners(eventName: 'connect'): ((origin: URL$1, targets: readonly Dispatcher[]) => void)[];
  listeners(eventName: 'disconnect'): ((origin: URL$1, targets: readonly Dispatcher[], error: Errors.UndiciError) => void)[];
  listeners(eventName: 'connectionError'): ((origin: URL$1, targets: readonly Dispatcher[], error: Errors.UndiciError) => void)[];
  listeners(eventName: 'drain'): ((origin: URL$1) => void)[];
  rawListeners(eventName: 'connect'): ((origin: URL$1, targets: readonly Dispatcher[]) => void)[];
  rawListeners(eventName: 'disconnect'): ((origin: URL$1, targets: readonly Dispatcher[], error: Errors.UndiciError) => void)[];
  rawListeners(eventName: 'connectionError'): ((origin: URL$1, targets: readonly Dispatcher[], error: Errors.UndiciError) => void)[];
  rawListeners(eventName: 'drain'): ((origin: URL$1) => void)[];
  emit(eventName: 'connect', origin: URL$1, targets: readonly Dispatcher[]): boolean;
  emit(eventName: 'disconnect', origin: URL$1, targets: readonly Dispatcher[], error: Errors.UndiciError): boolean;
  emit(eventName: 'connectionError', origin: URL$1, targets: readonly Dispatcher[], error: Errors.UndiciError): boolean;
  emit(eventName: 'drain', origin: URL$1): boolean;
}
declare namespace Dispatcher {
  export interface ComposedDispatcher extends Dispatcher {}
  export type DispatcherComposeInterceptor = (dispatch: Dispatcher['dispatch']) => Dispatcher['dispatch'];
  export interface DispatchOptions {
    origin?: string | URL$1;
    path: string;
    method: HttpMethod;
    /** Default: `null` */
    body?: string | Buffer | Uint8Array | Readable | null | FormData$1;
    /** Default: `null` */
    headers?: IncomingHttpHeaders | string[] | Iterable<[string, string | string[] | undefined]> | null;
    /** Query string params to be embedded in the request URL. Default: `null` */
    query?: Record<string, any>;
    /** Whether the requests can be safely retried or not. If `false` the request won't be sent until all preceding requests in the pipeline have completed. Default: `true` if `method` is `HEAD` or `GET`. */
    idempotent?: boolean;
    /** Whether the response is expected to take a long time and would end up blocking the pipeline. When this is set to `true` further pipelining will be avoided on the same connection until headers have been received. */
    blocking?: boolean;
    /** Upgrade the request. Should be used to specify the kind of upgrade i.e. `'Websocket'`. Default: `method === 'CONNECT' || null`. */
    upgrade?: boolean | string | null;
    /** The amount of time, in milliseconds, the parser will wait to receive the complete HTTP headers. Defaults to 300 seconds. */
    headersTimeout?: number | null;
    /** The timeout after which a request will time out, in milliseconds. Monitors time between receiving body data. Use 0 to disable it entirely. Defaults to 300 seconds. */
    bodyTimeout?: number | null;
    /** Whether the request should stablish a keep-alive or not. Default `false` */
    reset?: boolean;
    /** Whether Undici should throw an error upon receiving a 4xx or 5xx response from the server. Defaults to false */
    throwOnError?: boolean;
    /** For H2, it appends the expect: 100-continue header, and halts the request body until a 100-continue is received from the remote server*/
    expectContinue?: boolean;
  }
  export interface ConnectOptions {
    origin: string | URL$1;
    path: string;
    /** Default: `null` */
    headers?: IncomingHttpHeaders | string[] | null;
    /** Default: `null` */
    signal?: AbortSignal$1 | EventEmitter | null;
    /** This argument parameter is passed through to `ConnectData` */
    opaque?: unknown;
    /** Default: 0 */
    maxRedirections?: number;
    /** Default: false */
    redirectionLimitReached?: boolean;
    /** Default: `null` */
    responseHeader?: 'raw' | null;
  }
  export interface RequestOptions extends DispatchOptions {
    /** Default: `null` */
    opaque?: unknown;
    /** Default: `null` */
    signal?: AbortSignal$1 | EventEmitter | null;
    /** Default: 0 */
    maxRedirections?: number;
    /** Default: false */
    redirectionLimitReached?: boolean;
    /** Default: `null` */
    onInfo?: (info: {
      statusCode: number;
      headers: Record<string, string | string[]>;
    }) => void;
    /** Default: `null` */
    responseHeader?: 'raw' | null;
    /** Default: `64 KiB` */
    highWaterMark?: number;
  }
  export interface PipelineOptions extends RequestOptions {
    /** `true` if the `handler` will return an object stream. Default: `false` */
    objectMode?: boolean;
  }
  export interface UpgradeOptions {
    path: string;
    /** Default: `'GET'` */
    method?: string;
    /** Default: `null` */
    headers?: IncomingHttpHeaders | string[] | null;
    /** A string of comma separated protocols, in descending preference order. Default: `'Websocket'` */
    protocol?: string;
    /** Default: `null` */
    signal?: AbortSignal$1 | EventEmitter | null;
    /** Default: 0 */
    maxRedirections?: number;
    /** Default: false */
    redirectionLimitReached?: boolean;
    /** Default: `null` */
    responseHeader?: 'raw' | null;
  }
  export interface ConnectData {
    statusCode: number;
    headers: IncomingHttpHeaders;
    socket: Duplex;
    opaque: unknown;
  }
  export interface ResponseData {
    statusCode: number;
    headers: IncomingHttpHeaders;
    body: BodyReadable & BodyMixin;
    trailers: Record<string, string>;
    opaque: unknown;
    context: object;
  }
  export interface PipelineHandlerData {
    statusCode: number;
    headers: IncomingHttpHeaders;
    opaque: unknown;
    body: BodyReadable;
    context: object;
  }
  export interface StreamData {
    opaque: unknown;
    trailers: Record<string, string>;
  }
  export interface UpgradeData {
    headers: IncomingHttpHeaders;
    socket: Duplex;
    opaque: unknown;
  }
  export interface StreamFactoryData {
    statusCode: number;
    headers: IncomingHttpHeaders;
    opaque: unknown;
    context: object;
  }
  export type StreamFactory = (data: StreamFactoryData) => Writable;
  export interface DispatchHandlers {
    /** Invoked before request is dispatched on socket. May be invoked multiple times when a request is retried when the request at the head of the pipeline fails. */
    onConnect?(abort: (err?: Error) => void): void;
    /** Invoked when an error has occurred. */
    onError?(err: Error): void;
    /** Invoked when request is upgraded either due to a `Upgrade` header or `CONNECT` method. */
    onUpgrade?(statusCode: number, headers: Buffer[] | string[] | null, socket: Duplex): void;
    /** Invoked when response is received, before headers have been read. **/
    onResponseStarted?(): void;
    /** Invoked when statusCode and headers have been received. May be invoked multiple times due to 1xx informational headers. */
    onHeaders?(statusCode: number, headers: Buffer[], resume: () => void, statusText: string): boolean;
    /** Invoked when response payload data is received. */
    onData?(chunk: Buffer): boolean;
    /** Invoked when response payload and trailers have been received and the request has completed. */
    onComplete?(trailers: string[] | null): void;
    /** Invoked when a body chunk is sent to the server. May be invoked multiple times for chunked requests */
    onBodySent?(chunkSize: number, totalBytesSent: number): void;
  }
  export type PipelineHandler = (data: PipelineHandlerData) => Readable;
  export type HttpMethod = 'GET' | 'HEAD' | 'POST' | 'PUT' | 'DELETE' | 'CONNECT' | 'OPTIONS' | 'TRACE' | 'PATCH';
  /**
   * @link https://fetch.spec.whatwg.org/#body-mixin
   */
  interface BodyMixin {
    readonly body?: never;
    readonly bodyUsed: boolean;
    arrayBuffer(): Promise<ArrayBuffer>;
    blob(): Promise<Blob$1>;
    bytes(): Promise<Uint8Array>;
    formData(): Promise<never>;
    json(): Promise<unknown>;
    text(): Promise<string>;
  }
  export interface DispatchInterceptor {
    (dispatch: Dispatcher['dispatch']): Dispatcher['dispatch'];
  }
}
//#endregion
//#region node_modules/.pnpm/undici-types@6.21.0/node_modules/undici-types/mock-interceptor.d.ts
/** The scope associated with a mock dispatch. */
declare class MockScope<TData extends object = object> {
  constructor(mockDispatch: MockInterceptor.MockDispatch<TData>);
  /** Delay a reply by a set amount of time in ms. */
  delay(waitInMs: number): MockScope<TData>;
  /** Persist the defined mock data for the associated reply. It will return the defined mock data indefinitely. */
  persist(): MockScope<TData>;
  /** Define a reply for a set amount of matching requests. */
  times(repeatTimes: number): MockScope<TData>;
}
/** The interceptor for a Mock. */
declare class MockInterceptor {
  constructor(options: MockInterceptor.Options, mockDispatches: MockInterceptor.MockDispatch[]);
  /** Mock an undici request with the defined reply. */
  reply<TData extends object = object>(replyOptionsCallback: MockInterceptor.MockReplyOptionsCallback<TData>): MockScope<TData>;
  reply<TData extends object = object>(statusCode: number, data?: TData | Buffer | string | MockInterceptor.MockResponseDataHandler<TData>, responseOptions?: MockInterceptor.MockResponseOptions): MockScope<TData>;
  /** Mock an undici request by throwing the defined reply error. */
  replyWithError<TError extends Error = Error>(error: TError): MockScope;
  /** Set default reply headers on the interceptor for subsequent mocked replies. */
  defaultReplyHeaders(headers: IncomingHttpHeaders): MockInterceptor;
  /** Set default reply trailers on the interceptor for subsequent mocked replies. */
  defaultReplyTrailers(trailers: Record<string, string>): MockInterceptor;
  /** Set automatically calculated content-length header on subsequent mocked replies. */
  replyContentLength(): MockInterceptor;
}
declare namespace MockInterceptor {
  /** MockInterceptor options. */
  export interface Options {
    /** Path to intercept on. */
    path: string | RegExp | ((path: string) => boolean);
    /** Method to intercept on. Defaults to GET. */
    method?: string | RegExp | ((method: string) => boolean);
    /** Body to intercept on. */
    body?: string | RegExp | ((body: string) => boolean);
    /** Headers to intercept on. */
    headers?: Record<string, string | RegExp | ((body: string) => boolean)> | ((headers: Record<string, string>) => boolean);
    /** Query params to intercept on */
    query?: Record<string, any>;
  }
  export interface MockDispatch<TData extends object = object, TError extends Error = Error> extends Options {
    times: number | null;
    persist: boolean;
    consumed: boolean;
    data: MockDispatchData<TData, TError>;
  }
  export interface MockDispatchData<TData extends object = object, TError extends Error = Error> extends MockResponseOptions {
    error: TError | null;
    statusCode?: number;
    data?: TData | string;
  }
  export interface MockResponseOptions {
    headers?: IncomingHttpHeaders;
    trailers?: Record<string, string>;
  }
  export interface MockResponseCallbackOptions {
    path: string;
    method: string;
    headers?: Headers$1 | Record<string, string>;
    origin?: string;
    body?: BodyInit | Dispatcher.DispatchOptions['body'] | null;
    maxRedirections?: number;
  }
  export type MockResponseDataHandler<TData extends object = object> = (opts: MockResponseCallbackOptions) => TData | Buffer | string;
  export type MockReplyOptionsCallback<TData extends object = object> = (opts: MockResponseCallbackOptions) => {
    statusCode: number;
    data?: TData | Buffer | string;
    responseOptions?: MockResponseOptions;
  };
}
//#endregion
//#region src/auth.d.ts
/** File the desktop app writes its runtime auth context into. */
declare const MINIMAX_AUTH_FILENAME = "local-runtime.auth.json";
/** Directory holding it, relative to the user's home. */
declare const MINIMAX_DATA_DIR = ".minimax";
/** Region-specific gateways the desktop app ships with. */
declare const MINIMAX_GATEWAYS: {
  readonly cn: "https://agent.minimax.cn";
  readonly io: "https://agent.minimax.io";
  readonly com: "https://agent.minimaxi.com";
};
/** A gateway this plugin knows how to talk to. */
type MinimaxRegion = keyof typeof MINIMAX_GATEWAYS;
/** Every region, for a fallback sweep when the configured one fails. */
declare const MINIMAX_REGIONS: readonly MinimaxRegion[];
/**
 * Base URL for pi-ai's anthropic client on a region gateway.
 *
 * This must stop *before* the API version segment: the Anthropic SDK appends
 * `/v1/messages` itself, so a base ending in `/v1` produced the doubled path
 * `/mavis/api/v1/llm/v1/v1/messages`, which the gateway answers with
 * `503 direct_route_not_configured`. The correct request URL is therefore
 * `<this>/v1/messages`.
 */
declare function chatBaseUrl(region: MinimaxRegion): string;
/** Base URL of the authoritative model catalog on a region gateway. */
declare function catalogUrl(region: MinimaxRegion): string;
/** Default data directory, honouring the app's own override variables. */
declare function dataDir(env?: NodeJS.ProcessEnv): string;
/** Absolute path of the auth file this plugin reads. */
declare function authPath(env?: NodeJS.ProcessEnv): string;
/** The JWT claims this plugin acts on. */
interface TokenClaims {
  /** Expiry, seconds since the epoch. */
  exp: number;
  /** Account id the issuer embedded, when present. */
  userId?: string;
  /** Display name the issuer embedded, when present. */
  name?: string;
}
/** A decoded, still-valid-at-read-time credential. */
interface Credential {
  token: string;
  claims: TokenClaims;
  /** Milliseconds since the epoch, from the file's own `updatedAtMs`. */
  updatedAtMs?: number;
}
/** Why a credential could not be used, in a form the UI can render. */
type AuthFailure = {
  state: 'signed-out';
  reason: 'app-missing' | 'not-signed-in' | 'unreadable' | 'malformed';
} | {
  state: 'expired';
  expiresAtMs: number;
};
type AuthState = {
  state: 'signed-in';
  credential: Credential;
} | AuthFailure;
/**
 * Decode a JWT payload without verifying its signature.
 *
 * Only the expiry is trusted, and only to decide how loudly to warn: a token we
 * cannot parse is reported as malformed rather than silently accepted, and a
 * token that verifies as expired is reported as expired rather than sent. The
 * issuer remains the sole authority on both questions.
 */
declare function decodeClaims(token: string): TokenClaims | undefined;
/** Milliseconds until the token expires; negative once it has. */
declare function expiresInMs(claims: TokenClaims, now?: number): number;
/** How a remaining lifetime should be presented to the user. */
type ExpiryLevel = 'healthy' | 'expiring' | 'expired';
/** Classify a token's remaining lifetime for display. */
declare function expiryLevel(claims: TokenClaims, now?: number): ExpiryLevel;
/** Whole days left, rounded up so 1 hour reads as "1 day", not "0 days". */
declare function daysRemaining(claims: TokenClaims, now?: number): number;
/**
 * Parse the app's auth document into a state.
 *
 * Shared by the async and sync readers so the two can never disagree about what
 * counts as signed in.
 *
 * @param text - Raw file contents.
 * @param now - Clock, injected so expiry is testable.
 * @returns The usable credential, or why there is none.
 */
declare function parseAuthDocument(text: string, now?: number): AuthState;
/**
 * Read the desktop app's credential.
 *
 * Every failure mode is a state rather than an exception: a user who has not
 * installed or signed in yet is a normal condition the card renders, not an
 * error the host logs on every start.
 *
 * @param env - Environment used to locate the data directory.
 * @param now - Clock, injected so expiry is testable.
 * @returns The usable credential, or why there is none.
 */
declare function readCredential(env?: NodeJS.ProcessEnv, now?: number): Promise<AuthState>;
/**
 * The bearer token for the current request, or `undefined`.
 *
 * pi-ai's anthropic-messages client sends the resolved `apiKey` as `x-api-key`,
 * but MiniMax's gateway answers `{"code":401,"message":"token is required"}`
 * unless an `Authorization: Bearer` header is also present. That header has to
 * ride on the model descriptor ({@link Model.headers}), which is built inside
 * the provider's synchronous `getModels()` — hence the synchronous read here.
 * pi-ai calls `getModels()` once per operation, so the token is re-read per
 * request and a re-login takes effect without a restart.
 *
 * @param env - Environment used to locate the data directory.
 * @param now - Clock, injected so expiry is testable.
 * @returns The token, or `undefined` when there is no usable one.
 */
declare function bearerToken(env?: NodeJS.ProcessEnv, now?: number): string | undefined;
//#endregion
//#region src/catalog.d.ts
/**
 * The capability limits upstream declares for one model.
 *
 * Upstream publishes these per model since the 2026-12-03 catalog refresh, and
 * they are the numbers the gateway enforces: a request that carries more
 * attachments, or a larger inline image, than the model declares is refused.
 * The plugin's own image budget (20MiB, 2048px) is a *transport* limit; these
 * are the model's, and the smaller of the two is what a request may use.
 */
interface ModelCapabilities {
  /** How many attachments one request may carry. */
  maxAttachmentsCount?: number;
  /** The largest inline image, in bytes. */
  maxImageBytesInline?: number;
  /** The largest inline video, in bytes. */
  maxVideoBytesInline?: number;
  /** The largest request body, in bytes. */
  maxRequestBodyBytes?: number;
  /** Whether the model accepts files uploaded through the files API. */
  supportFilesApi?: boolean;
  /** Where a file is uploaded, when the files API is supported. */
  filesApiUploadEndpoint?: string;
  /**
   * How many images one request may carry.
   *
   * Upstream added this beside the attachment limits (the app's own catalog
   * declares 20 for the models it ships). It is a *per-request image ceiling*
   * and is not the same number as {@link maxAttachmentsCount}: an attachment
   * may be a video or a file, so the two limits apply to different things and
   * both are enforced.
   */
  maxImagesPerRequest?: number;
  /**
   * Whether the model accepts a JSON-object response format.
   *
   * Declared per model since the 3.1.23 app; the plugin reports it rather than
   * acting on it, because the host — not this plugin — decides the response
   * format a request asks for.
   */
  supportJsonObjectOutput?: boolean;
}
/**
 * The thinking request forms upstream declares for one model.
 *
 * The catalog lists the forms the desktop app itself offers, e.g.
 * `{"none-thinking": {"thinking": {"type": "disabled"}},
 *   "thinking": {"thinking": {"type": "adaptive"}}}`.
 *
 * The *adaptive* form is the one that matters here: it is what upstream now
 * asks for, and it is the form that carries a reasoning effort. The presence of
 * the disabled form is deliberately not treated as permission — the gateway
 * refuses it for a model whose `thinking_config.mode` is `forced_on`, which
 * upstream states separately and which the plugin honours.
 */
interface ThinkingVariants {
  /** Upstream accepts `thinking: {type: "adaptive"}`. */
  adaptive: boolean;
  /** Upstream lists a form that turns reasoning off. */
  noneThinking: boolean;
}
/**
 * The thinking modes upstream declares in `thinking_config.mode`.
 *
 * The app's own reader accepts exactly these four and drops the field for
 * anything else (measured in the 3.1.23 app on 2026-12-04), so a mode this
 * plugin does not know is read as "upstream said nothing" rather than guessed
 * at.
 *
 * - `switchable` — reasoning may be turned on and off.
 * - `forced_on` — reasoning is mandatory; a disabled form is refused.
 * - `forced_off` — reasoning must stay off; an enabled form is refused.
 * - `hidden` — no thinking control is offered at all, and reasoning follows
 *   the model's own `reasoning` flag at upstream's default effort.
 */
type ThinkingMode = 'switchable' | 'forced_on' | 'forced_off' | 'hidden';
/** One model as the upstream describes it. */
interface CatalogModel {
  id: string;
  name: string;
  contextWindow: number;
  maxOutputTokens?: number;
  /** Whether the model accepts tool definitions and emits `tool_use`. */
  toolCall: boolean;
  /** Whether the model emits reasoning blocks. */
  reasoning: boolean;
  /** Input modalities, e.g. `text`, `image`, `video`. */
  inputModalities: string[];
  /** Whether the model accepts images at all. */
  attachment: boolean;
  /** The capability limits upstream declares for this model. */
  capabilities?: ModelCapabilities;
  /** The thinking request forms upstream declares for this model. */
  variants?: ThinkingVariants;
  /** Upstream's default reasoning effort, when it names one. */
  defaultEffort?: string;
  /** Whether upstream marks this model as the one it recommends. */
  recommended?: boolean;
  /** Upstream's hint for each context window it offers, e.g. `higher_usage`. */
  contextWindowHints?: Record<string, string>;
  /**
   * Whether reasoning can be turned off for this model.
   *
   * Upstream states it per model in `thinking_config.mode`: a `switchable`
   * model accepts `thinking: {type: "disabled"}`, a `forced_on` model refuses
   * it with `400 ... requires adaptive thinking` (both measured against the live
   * gateway on 2026-11-10). Absent means upstream did not say, which is read as
   * "reasoning is mandatory".
   *
   * This is the derived, two-valued view kept for the models that only ever
   * said one of those two things; {@link thinkingMode} is the full answer and
   * is what the adapter decides on.
   */
  reasoningOptional?: boolean;
  /**
   * Upstream's own `thinking_config.mode`, when it names one this plugin knows.
   *
   * Read since the 3.1.23 app added `forced_off` and `hidden` to the two modes
   * that were there before: treating both as "reasoning is mandatory" would be
   * wrong in opposite directions, so the mode itself is carried.
   */
  thinkingMode?: ThinkingMode;
  /**
   * Upstream's `thinking_config.default_value`, when it says one.
   *
   * The app accepts only the *strings* `'true'` and `'false'` here and reads a
   * `switchable` model's default reasoning state from it, so anything else is
   * left unread rather than coerced.
   */
  thinkingDefault?: boolean;
  /**
   * The reasoning effort levels upstream declares (`effort_options`).
   *
   * Upstream publishes these per model since the 2026-12-03 catalog refresh,
   * e.g. `["default", "low", "medium", "high", "xhigh", "max"]`. They are
   * acted on: the adapter turns them into pi-ai's level map, so the host
   * offers exactly the levels the gateway declares and no others. The names
   * are kept as upstream spells them, so a level the plugin does not know can
   * still be recognised and passed through.
   */
  effortLevels?: string[];
  /** Upstream's own free-text hint for the model, when it sends one. */
  hint?: string;
  /**
   * Upstream's `options.reasoningSummary`, when it sends one.
   *
   * Reported, not applied: it describes how reasoning is summarised in the
   * answer, and pi-ai carries that on a per-request option the plugin's
   * profile does not reach.
   */
  reasoningSummary?: string;
}
/** Provider id registered with DSH, distinct from the upstream one. */
declare const MINIMAXCODE_PROVIDER_ID = "minimaxcode";
/**
 * Used when the catalog cannot be fetched, so the picker still offers the
 * models the desktop app is known to ship.
 *
 * Deliberately small and conservative: a fallback entry overstates nothing we
 * could not confirm. Last verified against the live catalog on 2026-12-13,
 * when upstream served four models in the order `MiniMax-M4`,
 * `DeepSeek-Flash`, `MiniMax-M3.1-Flash`, `MiniMax-M3` — the M Plan
 * subscription gained a self-hosted DeepSeek model that day, and the list
 * follows upstream's own `model_order` so the fallback picks in the order the
 * live answer would.
 *
 * The window is 1,000,000 rather than the 400,000 or 512,000 the upstream
 * `limit` block reports: those are the billing tier boundaries, and the
 * gateway itself was measured serving 946,206 tokens before refusing
 * ~1,050,000 with `invalid params, context window exceeds limit (2013)`.
 *
 * The reasoning modes are the upstream ones measured on 2026-12-13: `M3` is
 * `switchable` and accepts `thinking: {type: "disabled"}`, while
 * `DeepSeek-Flash`, `M3.1-Flash` and `M4` are `forced_on` and refuse it with
 * `400 ... requires adaptive thinking`. Encoding them here keeps the fallback
 * honest about what the gateway accepts even when no catalog could be fetched.
 *
 * No entry claims `recommended`: upstream marked `MiniMax-M4`
 * `advisor_recommended` on 2026-12-03, but the catalog served on 2026-12-13
 * declares it for no model, so the fallback does not either.
 */
declare const FALLBACK_MODELS: readonly CatalogModel[];
/** Where the currently served list came from. */
type CatalogSource = 'live' | 'fallback';
/**
 * Parse the upstream catalog document.
 *
 * Unknown providers are ignored rather than rejected: the endpoint serves every
 * provider the desktop app is configured for, and only MiniMax models belong in
 * this plugin's picker.
 *
 * @param document - Decoded response body.
 * @returns Models in upstream's order, or an empty list when none qualify.
 */
declare function parseCatalog(document: unknown): CatalogModel[];
/**
 * Holds the catalog and answers the picker's questions about it.
 *
 * Refreshes are explicit: the plugin refreshes at startup and on demand, and
 * keeps serving the last good snapshot while a refresh is in flight, so a
 * network blip never empties the model list.
 */
declare class MinimaxCatalog {
  #private;
  /** The models to serve right now. */
  current(): CatalogModel[];
  /** Provenance of {@link current}. */
  get source(): CatalogSource;
  /** When {@link current} was fetched, when it came from upstream. */
  get fetchedAtMs(): number | undefined;
  /** Why the last refresh failed, if one did. */
  get error(): string | undefined;
  /**
   * How long upstream says the served list may be kept, in seconds.
   *
   * Absent when the list is the built-in fallback or when upstream stated no
   * TTL; the caller then falls back to its own interval.
   */
  get ttlSeconds(): number | undefined;
  /**
   * Replace the served list, adopting upstream's own ordering.
   *
   * @returns Whether anything changed, so callers can skip a needless reload.
   */
  set(models: readonly CatalogModel[], source: CatalogSource, fetchedAtMs?: number, ttlSeconds?: number): boolean;
  /** Drop back to the built-in list, e.g. when the account signs out. */
  invalidate(): void;
  /**
   * Fetch the live catalog for a credential.
   *
   * Serialised through a single in-flight promise: a second caller joins the
   * first run rather than starting a duplicate request.
   *
   * @returns Whether the served list changed.
   */
  refresh(region: MinimaxRegion, credential: Credential, fetchImpl?: typeof fetch): Promise<boolean>;
  /** Identity the served catalog belongs to, if any. */
  get identity(): string | undefined;
}
//#endregion
//#region src/credits.d.ts
/** The desktop app's own OAuth client id. */
declare const MINIMAX_OAUTH_CLIENT_ID = "mcode-public";
/** Membership endpoint: carries the credit summary. */
declare const MEMBERSHIP_PATH = "/matrix/api/v1/commerce/get_membership_info";
/**
 * Reset-card list endpoint (open platform).
 *
 * A reset card is what lets an account whose window is spent start a fresh
 * one: the desktop app offers it as "Reset Now" once the subscription's
 * allowance is exhausted. The endpoint lives on the open-platform host and
 * takes the same OAuth bearer the usage summary takes — the open platform's
 * own plan key does not work here.
 */
declare const RESET_CARD_LIST_PATH = "/backend/account/reset_card/list";
/**
 * Rate-limit window endpoint the plugin used first.
 *
 * Kept as a fallback for an account whose open platform hands out no plan
 * key, since the documented path needs one.
 */
declare const REMAINS_PERCENT_PATH = "/backend/account/token_plan/remains_percent";
/**
 * The OAuth credential the account endpoints accept.
 *
 * `loginEpoch` is the app's own marker for the sign-in this credential belongs
 * to; it is read only to describe the record, never written back.
 */
interface OAuthCredential {
  /** The `mmoat_` bearer token. */
  token: string;
  /** The refresh token, when the app stored one. */
  refreshToken?: string;
  /** Expiry in milliseconds since the epoch, when known. */
  expiresAtMs?: number;
  /** The client the token was issued to. */
  clientId: string;
  /** Scopes the token carries. */
  scopes: string[];
  /** Audience the token was issued for. */
  audience: string;
  /** The app's login generation; the app only trusts a credential that matches its own. */
  generation?: number;
}
/**
 * Why the account data may be unavailable.
 *
 * `store-not-file` and `inconsistent` are the two states the 3.1.23 app's own
 * state file makes visible: a credential the app keeps somewhere this plugin
 * cannot read, and a credential file that no longer belongs to the app's
 * current sign-in.
 */
type OAuthState = {
  state: 'signed-in';
  credential: OAuthCredential;
} | {
  state: 'expired';
  credential: OAuthCredential;
} | {
  state: 'signed-out';
  reason: 'app-missing' | 'not-signed-in' | 'unreadable' | 'malformed' | 'store-not-file' | 'inconsistent';
};
/**
 * What the app's `auth-state.json` says about the credential beside it.
 *
 * The app added the file in 3.1.23 and trusts a stored credential only when the
 * two agree, so this is the app's own verdict on whether the credential file is
 * the one in use.
 */
interface DesktopAuthState {
  /** The app's own status word, e.g. `authenticated`, `refreshing`, `anonymous`. */
  status?: string;
  /** Where the app keeps the credential; `file` is the only kind it ships today. */
  storeKind?: string;
  /** The login generation the app currently considers current. */
  generation?: number;
  /** When the credential the state describes expires, in milliseconds. */
  expiresAtMs?: number;
  /** The build environment the sign-in belongs to. */
  buildEnv?: string;
  /** The region the sign-in belongs to. */
  region?: string;
  /** The client the sign-in belongs to. */
  clientId?: string;
}
/** Which record of a credential document to read, when the caller knows. */
interface OAuthRecordPreference {
  /** The client the record must have been issued to. */
  clientId?: string;
  /** The login generation the record must carry. */
  generation?: number;
}
/**
 * Parse the app's credential document.
 *
 * The record key is generated per install, so the record is found by value
 * rather than by a hard-coded name — and, where the caller knows more, by the
 * client and generation it belongs to. A file can hold more than one record
 * (an older sign-in beside a newer one), and reading the first one by position
 * is how a working machine ends up reporting someone else's token.
 *
 * @param text - Raw file contents.
 * @param now - Clock, injected so expiry is testable.
 * @param preferred - Which record to prefer, when the caller knows.
 * @returns The credential, or why there is none.
 */
declare function parseOAuthDocument(text: string, now?: number, preferred?: OAuthRecordPreference): OAuthState;
/**
 * Read the desktop app's OAuth credential.
 *
 * Every failure is a state, not an exception: an app that is not installed, or
 * not signed in, is a normal condition the UI renders rather than an error the
 * host logs on every request.
 */
declare function readOAuthCredential(region: MinimaxRegion, env?: NodeJS.ProcessEnv, now?: number, preferred?: OAuthRecordPreference): Promise<OAuthState>;
/**
 * Read the app's own sign-in state, when it keeps one.
 *
 * The file arrived in app 3.1.23; an older install has none, and its absence is
 * not a problem — the credential file alone is then the whole answer.
 *
 * @returns The state, or `undefined` when there is no readable state file.
 */
declare function readDesktopAuthState(region: MinimaxRegion, env?: NodeJS.ProcessEnv): Promise<DesktopAuthState | undefined>;
/**
 * Read the credential the account endpoints may be called with.
 *
 * This is a read and nothing else: an expired token stays expired, because
 * renewing it would mean writing a rotated pair back into a store the app now
 * validates against its own state file. What the app's state file adds is the
 * reason — a credential the app is not currently using, a store this plugin
 * cannot read, or a sign-in the app is in the middle of replacing — so the card
 * can say which of those it is instead of showing a bare expiry.
 *
 * @param region - Region whose credential file to read.
 * @param env - Environment used to locate the data directory.
 * @param now - Clock, injected so expiry is testable.
 * @returns The credential, or why there is none.
 */
declare function ensureOAuthCredential(region: MinimaxRegion, env?: NodeJS.ProcessEnv, now?: number): Promise<OAuthState>;
/** The credit balance the desktop app shows. */
interface CreditSummary {
  /** Remaining credits, free plus purchased. */
  total: number;
  /** Remaining purchased credits. */
  purchased: number;
  /** Remaining free (granted) credits. */
  free: number;
}
/**
 * The plan the account subscribes to.
 *
 * An account without one still reads a balance — it simply has no rolling
 * windows, which is what the limit readout used to report as missing. With a
 * plan the upstream names the tier and the day it ends, and both are worth
 * showing: the tier says what the account has, the day says how long it has.
 */
interface PlanSummary {
  /** The tier's name, as the upstream spells it ("Go"). */
  tier?: string;
  /** When the plan ends, in milliseconds since the epoch. */
  expiresAtMs?: number;
  /** Whether the upstream reports an active plan at all. */
  active: boolean;
  /** The upstream's numeric kind of plan. */
  planType?: number;
  /** Whether the plan renews by itself. */
  willRenewal?: boolean;
  /** Whether the account may move to another plan. */
  canUpgrade?: boolean;
  /** The plan the account would move to, when upstream names one. */
  nextPlanName?: string;
  /** What an upgrade would be, in the upstream's own words ("Month"). */
  upgradeAction?: string;
  /** Whether the account is a pro builder. */
  isProBuilder?: boolean;
  /** Whether the account has moved onto the credit pool. */
  migratedToOp?: boolean;
  /** The upstream's identifier for the account's credit group. */
  opGroupId?: string;
  /** The upstream's identifier for the plan combination held. */
  comboId?: string;
  /** Credits granted but not yet usable. */
  pendingCredit?: number;
  /** Where the plan was bought. */
  purchaseSource?: number;
  /** The daily login gift the account has left to claim. */
  dailyGiftCredit?: number;
}
/**
 * Read the plan out of a membership response.
 *
 * The upstream only fills these in for an account that subscribes: without a
 * plan `has_token_plan` is false and the tier is absent. `subscription_type`
 * says so too — "mplan" once a plan is held, "none" before.
 *
 * @returns The plan, or `undefined` when the response carries no plan fields.
 */
declare function parsePlanSummary(document: unknown): PlanSummary | undefined;
/**
 * What the account may use of one model.
 *
 * Upstream publishes a `model_display` map beside the plan, keyed
 * `<provider>/<model id>`, e.g.
 * `{"minimax/MiniMax-M4": {"access_state": "available"}}`.
 *
 * The state is the upstream's own word and is carried through unchanged: the
 * plugin does not invent a vocabulary for it, because a state the plugin
 * guessed at would be wrong the moment upstream adds another one.
 */
interface ModelAccess {
  /** The model id, without the provider prefix. */
  modelId: string;
  /** Upstream's own access state, e.g. `available`. */
  accessState: string;
  /** The upstream's own subtitle, when it sends one. */
  subtitle?: string;
}
/**
 * A limited-time activity the account can take part in.
 *
 * Upstream publishes this beside the plan as `managed_model_group_display`,
 * e.g. `{"activity_subtitle": "闲时 0.5× 消耗",
 * "tooltip": "限时活动：每日 23:00 至次日 09:00，语言模型额度消耗减半。"}`.
 *
 * It is worth showing because it changes what a request costs: the same
 * conversation costs half during the hours the notice names.
 */
interface ActivityNotice {
  /** The upstream's own headline. */
  subtitle: string;
  /** The upstream's own explanation. */
  tooltip?: string;
}
/**
 * One page of cards, and the total the upstream counts.
 *
 * The total is upstream's own count of the cards the account holds; it is
 * larger than the page whenever the account has more cards than one page
 * carries.
 */
interface ResetCardPage {
  /** The cards on this page. */
  cards: ResetCard[];
  /** How many cards the account holds in total, when upstream says. */
  total?: number;
}
/**
 * One reset card, as the upstream lists it.
 *
 * A card is a permission to start a new window, so the fact that matters most
 * about it is when it stops being usable: `expire_time` is the deadline, and
 * the upstream drops the card once that has passed. `extra` is the upstream's
 * own label for the card when it sends one ("M4发布"), which is worth keeping
 * because it says why the card was issued.
 */
interface ResetCard {
  /** The card's own identifier. */
  id: string;
  /** The upstream's own label for the card, when it sends one. */
  label?: string;
  /**
   * What issued the card, in the upstream's own code, e.g. `manual_renew`.
   *
   * It only travels when the upstream wrapped its label in a JSON object: a
   * plain label says all there is to say, and a code beside it would be noise.
   */
  trigger?: string;
  /** Where the card came from, e.g. `mcode_signin`. */
  sourceType?: string;
  /** When the card was issued, in milliseconds since the epoch. */
  createdAtMs?: number;
  /** When the card stops being usable, in milliseconds since the epoch. */
  expiresAtMs: number;
  /**
   * The opaque reference the spend call needs beside the source type.
   *
   * A card is named upstream by the pair (`source_type`, `out_biz_no`), so a
   * card that lists without one can be shown but not spent. It is optional
   * here for exactly that reason: the list stays readable when upstream sends
   * a card it will not let anyone use.
   */
  outBizNo?: string;
}
/**
 * Read the reset cards out of a list answer.
 *
 * The answer is `{"cards": [...], "total": 3}`. A card without an id, or
 * without a usable deadline, is skipped rather than allowed to spoil the rest:
 * one malformed entry must not hide the cards that are fine, and a card
 * without a deadline cannot be told apart from one that is still usable.
 *
 * @param document - The list answer.
 * @returns The cards, soonest expiry first.
 */
declare function parseResetCards(document: unknown): ResetCard[];
/**
 * Read the reset cards the account may use.
 *
 * The endpoint lives on the open-platform host and takes the same OAuth bearer
 * the membership endpoint takes; the query is the one the desktop app sends —
 * a page and a size. The list is paged, so the read continues until every card
 * the upstream counts has been seen.
 *
 * @param credential - The account's OAuth credential.
 * @param region - The region whose open platform answers.
 * @param fetchImpl - The fetch implementation to use.
 * @returns The cards the account holds, and the total when upstream states it.
 */
declare function fetchResetCards(credential: OAuthCredential, region: MinimaxRegion, fetchImpl?: typeof fetch): Promise<ResetCardPage>;
/**
 * Read the credit summary out of a membership response.
 *
 * The app's settings page prefers the summary and falls back to the flat
 * balance fields, so the same fallback chain is used here.
 */
declare function parseCreditSummary(document: unknown): CreditSummary | undefined;
/**
 * Fetch the membership document.
 *
 * One answer carries several things: the credit balance, the plan the
 * account subscribes to, and when that plan ends. They are read together so
 * that the account is asked once.
 */
declare function fetchMembershipDocument(credential: OAuthCredential, region: MinimaxRegion, fetchImpl?: typeof fetch): Promise<Record<string, unknown> | undefined>;
/**
 * Fetch the current credit balance.
 *
 * @returns The balance, or `undefined` when the account has no credit summary.
 */
declare function fetchCreditSummary(credential: OAuthCredential, region: MinimaxRegion, fetchImpl?: typeof fetch): Promise<CreditSummary | undefined>;
/** The balance plus what changed since the previous read. */
interface CreditSnapshot {
  summary: CreditSummary;
  /** Milliseconds since the epoch, when the balance was read. */
  fetchedAtMs: number;
  /**
   * Credits consumed since the previous read.
   *
   * The upstream balance is a live counter, so the difference between two
   * reads is the credits actually spent in between. It can be negative when
   * credits are granted (the app grants credits daily), and it counts every
   * client of the account, not just this one.
   */
  consumed: number;
}
/**
 * One grant of credits.
 *
 * Credits are granted in lots, and each lot carries its own expiry: the
 * desktop app grants credits daily, and a lot falls due thirty calendar days
 * after the day it was granted, at midnight in the account's own timezone.
 * Credits in a lot are lost when that moment arrives.
 */
interface CreditLot {
  /** How much this lot was granted. */
  granted: number;
  /** How much of it is left. */
  remaining: number;
  /** How much of it has been used. */
  consumed: number;
  /** When the lot was granted, in milliseconds since the epoch. */
  grantedAtMs: number;
  /** When the lot expires, in milliseconds since the epoch. */
  expireAtMs: number;
  /** The upstream's kind of lot, when it says. */
  creditType?: number;
}
/** One metered window: a span of time and how much of its allowance went. */
interface UsageWindow {
  /** The share of the window's allowance already used, in percent. */
  usedPercent: number;
  /** When the window opened, in milliseconds since the epoch. */
  startAtMs: number;
  /** When the window closes and the allowance resets, in milliseconds since the epoch. */
  resetAtMs: number;
}
/** The two rolling windows the plan meters usage in. */
interface RateLimitWindows {
  /** The short window (five hours on the plans seen so far). */
  interval: UsageWindow;
  /** The weekly window (seven days on the plans seen so far). */
  weekly: UsageWindow;
}
/**
 * Read the two rate-limit windows out of a remains response.
 *
 * The upstream answers with one entry per metered group; the general one is
 * the only one the plan meters today, and the first entry is used when it is
 * absent. The window length is derived from the entry's own endpoints rather
 * than assumed to be five hours or seven days — the plan's terms have
 * changed before, and the display should follow whatever the server says.
 *
 * A window the server marks as unlimited (`current_*_status` of 3) carries no
 * allowance to be a percentage of, so it produces no window at all: reporting
 * "0%" of an unlimited quota would be a number nobody can act on.
 *
 * **Which share the upstream reports changed.** It used to answer with the
 * share already used, as a string ("19%"); with a plan subscribed it answers
 * with the share still *remaining*, as a plain number (90). Both are
 * accepted, and the two are opposites, so what leaves this function is
 * always the share used — otherwise the same window would read 90% used on
 * a plan that has barely spent anything.
 */
declare function parseRateLimitWindows(document: unknown): RateLimitWindows | undefined;
/**
 * Fetch the plan's two rate-limit windows from the older open-platform path.
 *
 * The endpoint lives on the open-platform host, like the usage summary, and
 * answers the same OAuth credential the membership endpoint takes. The JWT the
 * model gateway accepts does not work here: this is an account endpoint.
 *
 * @returns The windows, or `undefined` when the response carries none.
 */
declare function fetchRateLimitWindows(credential: OAuthCredential, region: MinimaxRegion, fetchImpl?: typeof fetch): Promise<RateLimitWindows | undefined>;
/**
 * What one read of the credit-pool document yields.
 *
 * The document answers two questions at once: which key the open platform
 * issues to this account, and how the account wants its allowance and its
 * credits spent. Reading it once gives both, which is why they are not two
 * requests.
 */
interface CreditPoolRead {
  /** The open platform's plan key, when the account has one. */
  apiKey?: string;
  /** The spending preferences beside it, when the upstream offers them. */
  preferences?: CreditPreferences;
}
/**
 * The account's usage profile, as the upstream summarizes it.
 *
 * The desktop app asks for this once a day and shows it as a yearly heatmap
 * with a few headline numbers. It is the only place the upstream says how the
 * account actually uses its tokens, and none of it is visible elsewhere: the
 * balance says how much is left, not how much was spent or how the account
 * compares with other users.
 */
interface UsageProfile {
  /** Days the summary window covers. */
  totalDays?: number;
  /** Days in the window that saw any usage. */
  activeDays?: number;
  /** Consecutive days of use up to today. */
  currentConsecutiveDays?: number;
  /** Tokens consumed in the window, in the upstream's own wording ("826.14M"). */
  totalTokenConsumed?: string;
  /** Where the account sits among other users, in percent (10.3 = above 89.7% of users). */
  usageRankingPercent?: number;
  /** The busiest day in the window. */
  mostActiveDay?: {
    date?: string;
    tokenCount?: string;
  };
  /** When the upstream last refreshed the summary. */
  lastUpdateTime?: string;
  /** Daily token usage, oldest first. */
  dailyTokenUsage?: number[];
  /** The same daily usage, dated: the series the heatmap draws. */
  dailyUsage?: DailyUsageSeries;
  /** The window's tokens, per model, largest first. */
  modelTotals?: ModelUsageEntry[];
  /** The window's cache hit rate, in percent. */
  cacheHitPercent?: number;
}
/**
 * One day of the account's token usage.
 *
 * The upstream counts a day's tokens as the input plus the output of that
 * day; the cached tokens are left out of the day total, so a day spent
 * reading from the cache reads lower here than the account's own bill would
 * put it.
 */
interface DailyUsageEntry {
  /** The day, as `YYYY-MM-DD`. */
  date: string;
  /** Tokens spent that day. */
  tokens: number;
  /** The models that spent the day's tokens, when the upstream names them. */
  models?: ModelUsageEntry[];
  /** The day's cache hit rate, in percent. */
  cacheHitPercent?: number;
  /**
   * The day's tokens that were read out of the cache.
   *
   * The upstream counts the cached tokens as part of the day's input, so this
   * is a part of the day's total rather than an addition to it: the day's
   * tokens are the cached ones, the fresh ones and the output, and the three
   * of them together are what the day spent.
   */
  cacheTokens?: number;
  /** The day's tokens that were read as fresh input, the ones not in the cache. */
  freshTokens?: number;
  /** The day's tokens that were written as output. */
  outputTokens?: number;
}
/**
 * One model's share of one day's tokens.
 *
 * The upstream splits a day by model and says how much of the day's tokens
 * each model read from the cache. The two numbers together say something the
 * day's total cannot: how the account actually spent its tokens.
 */
interface ModelUsageEntry {
  /** The model's own name, as the upstream writes it. */
  model: string;
  /** The tokens this model spent that day. */
  tokens: number;
  /** The tokens read as input. */
  inputTokens?: number;
  /** The tokens written as output. */
  outputTokens?: number;
  /** The tokens read from the cache. */
  cacheReadTokens?: number;
  /** The tokens written into the cache. */
  cacheCreateTokens?: number;
  /** The share of this model's tokens that came from the cache, in percent. */
  cacheHitPercent?: number;
}
/**
 * The account's daily token usage over a window of days.
 *
 * The window is stated by its own ends rather than by its length, because a
 * heatmap has to place a day on a calendar: the ends say where the first and
 * the last day fall, and the days that saw usage say how much each of them
 * saw. A day with no usage is left out — an empty cell says the same thing
 * as a zero would, and keeps the payload small.
 */
interface DailyUsageSeries {
  /** The first day the window covers, as `YYYY-MM-DD`. */
  from: string;
  /** The last day the window covers, as `YYYY-MM-DD`. */
  to: string;
  /** The days that saw usage, oldest first. */
  days: DailyUsageEntry[];
}
/** What a quota read found. */
interface RateLimitRead {
  /** The windows, when the plan meters any. */
  windows?: RateLimitWindows;
  /** Why there are none, when the upstream said so plainly. */
  absence?: 'no-subscription';
  /** Why the read failed, when it did. */
  error?: string;
}
/** What the lots say about credits that are about to be lost. */
interface ExpirySummary {
  /** Credits in lots that expire within {@link EXPIRING_WINDOW_DAYS} days. */
  expiring: number;
  /** How many lots that is. */
  expiringLots: number;
  /** Credits in lots that expire within {@link EXPIRING_HORIZON_DAYS} days. */
  expiringSoon: number;
  /** When the next lot with credits left expires. */
  nextExpiryAtMs?: number;
  /** The next lots with credits left, soonest first. */
  upcoming: {
    amount: number;
    expireAtMs: number;
  }[];
  /** Credits left across every lot. */
  totalRemaining: number;
}
/**
 * Keeps the current balance and the change between reads.
 *
 * The first read has nothing to compare against, so it reports no movement
 * rather than pretending the whole balance was spent.
 */
declare class MinimaxCredits {
  #private;
  /** The balance as last read. */
  get snapshot(): CreditSnapshot | undefined;
  /** Why the last read failed, when one did. */
  get error(): string | undefined;
  /** The credit lots as last read. */
  get lots(): readonly CreditLot[];
  /** What the lots say about expiry, when the ledger could be read. */
  get expiry(): ExpirySummary | undefined;
  /** When the ledger was last read. */
  get ledgerAtMs(): number | undefined;
  /** Why the ledger could not be read, when it could not. */
  get ledgerError(): string | undefined;
  /** The plan's rate-limit windows as last read. */
  get rateLimit(): RateLimitWindows | undefined;
  /** Why the windows could not be read, when they could not. */
  get rateLimitError(): string | undefined;
  /** The plan the account subscribes to, as the last read found it. */
  get plan(): PlanSummary | undefined;
  /**
   * What the account may use of each model, as the last read found it.
   *
   * Upstream publishes this beside the plan, keyed `<provider>/<model id>`.
   * The states are the upstream's own words.
   */
  get modelAccess(): readonly ModelAccess[];
  /**
   * The limited-time activity the account can take part in, when there is one.
   *
   * Upstream publishes it beside the plan; it is worth showing because it
   * changes what a request costs.
   */
  get activity(): ActivityNotice | undefined;
  /**
   * The reset cards the account holds, as the last read found them.
   *
   * Only cards that are still usable are kept: a card whose deadline has
   * passed cannot reset anything, and listing it would invite a reader to
   * count on a card that is already gone.
   */
  get resetCards(): readonly ResetCard[];
  /** Why the reset cards could not be read, when they could not. */
  get resetCardsError(): string | undefined;
  /** How the account wants its allowance and its credits spent, as last read. */
  get preferences(): CreditPreferences | undefined;
  /** Why the spending preferences could not be read, when they could not. */
  get preferencesError(): string | undefined;
  /** When the spending preferences were last read. */
  get preferencesAtMs(): number | undefined;
  /** Why the plan has no windows, when the upstream said so plainly. */
  get rateLimitAbsence(): 'no-subscription' | undefined;
  /** When the windows were last read. */
  get rateLimitAtMs(): number | undefined;
  /** The account's usage profile as last read. */
  get usageProfile(): UsageProfile | undefined;
  /** Why the usage profile could not be read, when it could not. */
  get usageProfileError(): string | undefined;
  /**
   * Read the balance and record how much was consumed since the last read.
   *
   * The credit ledger is read alongside it, but a ledger that cannot be read
   * never hides the balance: the two come from different endpoints and only
   * the balance is essential. The rate-limit windows and the usage profile
   * ride along under the same rule — they come from yet other endpoints, and
   * none of the four takes the others down with it.
   *
   * @returns Whether the balance changed.
   */
  refresh(credential: OAuthCredential, region: MinimaxRegion, fetchImpl?: typeof fetch, now?: number): Promise<boolean>;
  /**
   * Read the credit ledger and work out what is about to expire.
   *
   * A failure here is remembered but never thrown: the balance is what the
   * user needs most, and a ledger that is temporarily unavailable must not
   * take it down with it.
   */
  refreshLedger(credential: OAuthCredential, region: MinimaxRegion, fetchImpl?: typeof fetch, now?: number): Promise<void>;
  /**
   * Read the plan's rate-limit windows.
   *
   * Same rule as the ledger: a failure is remembered but never thrown, and a
   * window that cannot be read leaves the last one on display.
   */
  refreshRateLimit(credential: OAuthCredential, region: MinimaxRegion, fetchImpl?: typeof fetch, now?: number): Promise<void>;
  /**
   * Read the account's usage profile.
   *
   * Same rule as the ledger: a failure is remembered but never thrown, and a
   * profile that cannot be read leaves the last one on display.
   */
  refreshUsageProfile(credential: OAuthCredential, region: MinimaxRegion, fetchImpl?: typeof fetch): Promise<void>;
  /**
   * Read the reset cards the account holds.
   *
   * Same rule as the ledger: a failure is remembered but never thrown, and
   * cards that cannot be read leave the last ones on display. Cards whose
   * deadline has passed are dropped, the way the desktop app drops them.
   */
  refreshResetCards(credential: OAuthCredential, region: MinimaxRegion, fetchImpl?: typeof fetch, now?: number): Promise<void>;
  /**
   * Read the spending preferences the account holds.
   *
   * Same rule as the ledger: a failure is remembered but never thrown. The
   * preferences share a document with the plan key, so a read that already
   * happened is reused rather than repeated.
   */
  refreshPreferences(credential: OAuthCredential, region: MinimaxRegion, fetchImpl?: typeof fetch, now?: number): Promise<void>;
  /**
   * Read the credit-pool document, reusing a recent read.
   *
   * The plan key and the spending preferences are one answer, so they are one
   * read. The cache is short because the preferences are the one thing here
   * that the person can change while the plugin runs, and a stale answer would
   * show a switch in the position it no longer holds.
   */
  readPool(credential: OAuthCredential, region: MinimaxRegion, fetchImpl?: typeof fetch, now?: number): Promise<CreditPoolRead>;
  /**
   * Forget the cached credit-pool document.
   *
   * Called when a preference was just written: the answer the write returned
   * is the new truth, and the cached document is now the old one.
   */
  invalidatePool(): void;
  /**
   * Forget everything the last account's reads brought in.
   *
   * Every value this store holds belongs to one account: the balance, the
   * ledger, the plan, the windows, the usage profile, the reset cards. When
   * the pool changes which account is in charge, the numbers left here are
   * not merely out of date — they are *another account's* numbers, and
   * showing them under the new account's name is a wrong answer rather than
   * a stale one.
   *
   * The next read refills the store; until then the card says the balance is
   * unavailable, which is the truth.
   */
  reset(): void;
  /**
   * Record a preference that was just written.
   *
   * The write's own answer is the authority, so it is stored rather than
   * re-read: a second read would be a request spent on a fact already in
   * hand, and it could race the write it is meant to confirm.
   */
  applyPreference(which: 'fallback' | 'highCost', enabled: boolean): void;
  /**
   * Read the windows from whichever endpoint can answer.
   *
   * The documented endpoint needs the open platform's plan key, which the
   * same platform hands out; the key is remembered because it does not
   * change from one read to the next. An account with no key at all still
   * gets the older path's answer.
   */
  readWindows(credential: OAuthCredential, region: MinimaxRegion, fetchImpl?: typeof fetch): Promise<RateLimitRead>;
}
/**
 * How the account wants its allowance and its credits spent.
 *
 * Upstream meters a request against the plan's own windows first and only
 * then against the credits the account holds, and the second half of that
 * order is a setting: with the fallback off, a request made once a window is
 * spent is refused outright — `2067`, "Token Plan usage reached its limit" —
 * however many credits sit on the account. The other flag is narrower: it
 * makes the picture and video endpoints spend paid credits first, before the
 * plan's allowance, which is what someone with a large credit balance and a
 * small allowance wants.
 *
 * Both live in the same document the plan key comes from, so reading them
 * costs no extra request; only changing them does.
 */
interface CreditPreferences {
  /** Whether credits may be spent once a plan window is exhausted. */
  fallbackEnabled?: boolean;
  /** Whether the picture and video endpoints spend paid credits first. */
  creditFirstForHighCost?: boolean;
  /** The credit pool's total, as the open platform counts it. */
  totalCredits?: number;
  /** The credit pool's spent share. */
  usedCredits?: number;
  /** The credit pool's remaining share. */
  remainingCredits?: number;
}
//#endregion
//#region src/usage.d.ts
/**
 * What a conversation actually cost.
 *
 * Every response from the gateway carries its own usage counters, so the
 * consumption of a session can be measured exactly rather than estimated from
 * the transcript. The upstream sends four numbers, and the distinction
 * between them matters: `input_tokens` counts only the tokens that missed the
 * prompt cache, so a naive sum understates a long conversation badly.
 *
 * The conversion to money uses MiniMax's published domestic price list
 * (元/百万 tokens). It is an equivalent amount, not a charge: the credits the
 * desktop app shows are a separate resource, and MiniMax publishes no
 * numeric exchange rate between the two.
 *
 * @module dsh-connect-minimaxcode/usage
 */
/** Token counts of one request, as the gateway reported them. */
interface ModelUsage {
  /** Tokens sent that missed the prompt cache. */
  inputTokens: number;
  /** Tokens produced. */
  outputTokens: number;
  /** Tokens served from the prompt cache. */
  cacheReadTokens: number;
  /** Tokens written into the prompt cache. */
  cacheWriteTokens: number;
  /** Tokens spent reasoning, when the model reports them separately. */
  reasoningTokens: number;
}
/** An empty usage record. */
declare const EMPTY_USAGE: ModelUsage;
/** Prices in 元 per million tokens, from MiniMax's domestic price list. */
interface ModelPrice {
  input: number;
  output: number;
  cacheRead: number;
}
/**
 * The published domestic prices of the models this plugin serves.
 *
 * `MiniMax-M4` was added on 2026-12-04 from MiniMax's own domestic price list
 * (输入 5 元 / 输出 20 元 / 缓存读取 0.3 元，每百万 tokens). No second, larger
 * tier is published for it, so none is invented here — a doubled price for a
 * request the upstream bills at the base rate would be a wrong number, not a
 * careful one.
 *
 * `DeepSeek-Flash` was added on 2026-12-13, the day M Plan started serving it.
 * MiniMax states the model is priced at DeepSeek's own published list price,
 * 100% aligned with its peak/off-peak schedule: peak (08:00–22:00) is 输入 2 元
 * / 输出 8 元 / 缓存命中 0.04 元 per million tokens, and off-peak is half of
 * each. The meter keeps no clock, so the peak rates are the ones recorded and
 * an estimate is an upper bound rather than the amount a night-time request
 * actually stood for.
 */
declare const MODEL_PRICES: Readonly<Record<string, ModelPrice>>;
/**
 * The price for one model at one input size.
 *
 * M3 is billed in two tiers: requests above 512k input tokens cost double.
 * The tier is decided by the billed input, which is the uncached input plus
 * the cache read. M4 publishes one rate only, so its price does not move with
 * the input size.
 */
declare function priceFor(model: string, billedInputTokens: number): ModelPrice | undefined;
/**
 * The equivalent amount of one request, in 元.
 *
 * Returns `undefined` for a model without a published price, rather than
 * pretending the request was free.
 */
declare function estimateCny(model: string, usage: ModelUsage): number | undefined;
/** One recorded request. */
interface UsageRecord {
  model: string;
  usage: ModelUsage;
  /** Equivalent amount in 元, when the model has a published price. */
  cny?: number;
}
/**
 * Accumulates what the sessions routed through this plugin have used.
 *
 * The meter is the plugin's own view: it counts the requests this host made,
 * with the counters the gateway returned. It is not the account's total, and
 * it is not the credit balance — the balance comes from the account API.
 */
declare class UsageMeter {
  #private;
  /** Every recorded request, oldest first. */
  get records(): readonly UsageRecord[];
  /** The most recent request. */
  get last(): UsageRecord | undefined;
  /** Record one request's usage. */
  record(model: string, usage: ModelUsage): UsageRecord;
  /** Totals across every recorded request. */
  totals(): ModelUsage;
  /** Totals per model. */
  byModel(): ReadonlyMap<string, ModelUsage>;
  /** The equivalent amount of everything recorded, in 元. */
  estimatedCny(): number;
  /** Forget everything recorded. */
  reset(): void;
}
//#endregion
//#region src/failure.d.ts
/**
 * What a failure is, and what it costs.
 *
 * A refusal from the upstream arrives in several shapes: an HTTP status, a
 * business code, a sentence, sometimes all three. The reader needs three
 * things out of it and none of them is the code: what kind of failure it is
 * (so the remedy can be said), whether the upstream had already accepted the
 * work (so a retry is not made to spend twice), and the upstream's own words
 * (so a report carries the evidence).
 *
 * The classification reads the failure's *shape* — the HTTP status and the
 * wording — and never names another system's identifiers. A code that some
 * other component owns may be renamed or withdrawn; the fact it stands for
 * does not go with it, so a classifier that keyed on that code would one day
 * quietly stop matching. A classifier that keyed on the *kind* of failure
 * keeps working across renames, and only has to be extended when a genuinely
 * new kind appears.
 *
 * Two shapes are deliberately kept apart, because the difference decides
 * whether a retry is sensible:
 *
 *  - a failure that cost nothing (a bad parameter, a refused credential, a
 *    request this process refused to send) is fixed by changing something
 *    and trying again, so it carries no wait;
 *  - a failure that happened *after* the upstream accepted the work may
 *    already have been charged for, so the caller is told to hold off.
 */
/** The kinds of failure this plugin distinguishes. */
type FailureKind =
/** The credential was refused; signing in again is the remedy. */
'credentials' |
/** The request itself was wrong; changing it is the remedy. */
'parameters' |
/** The account holds no plan; only a subscription is the remedy. */
'subscription' |
/** The allowance is spent; waiting is the remedy. */
'quota' |
/** The upstream is throttling; waiting is the remedy. */
'rate-limited' |
/** The upstream refused in a way this plugin does not recognise. */
'upstream' |
/** The request never left this process, so nothing was spent. */
'local';
//#endregion
//#region src/rotation.d.ts
/** A cooldown recorded against one account. */
interface AccountCooldown {
  /** When the account may be used again, in milliseconds since the epoch. */
  untilMs: number;
  /** What kind of refusal put it here. */
  kind: FailureKind;
  /** When the refusal happened, in milliseconds since the epoch. */
  atMs: number;
}
//#endregion
//#region src/credentials.d.ts
/** The file the plugin's own credential lives in. */
declare const PLUGIN_CREDENTIAL_FILENAME = ".minimaxcode-auth.json";
/** The file the plugin's own settings and session live in. */
declare const PLUGIN_STATE_FILENAME = ".minimaxcode-state.json";
/** The file the plugin's extra accounts live in, beside the primary credential. */
declare const PLUGIN_ACCOUNTS_FILENAME = ".minimaxcode-accounts.json";
/** The account id that names the primary sign-in: the single credential file, or the desktop app's login. */
declare const DEFAULT_ACCOUNT_ID = "default";
/** The credential the plugin obtained for itself. */
interface PluginCredential {
  /** The document's shape. */
  schemaVersion: number;
  /** The OAuth client the token was issued to. */
  clientId: string;
  /** The scopes the token carries. */
  scopes: string[];
  /** The audience the token was issued for. */
  audience: string;
  /** The `mmoat_` bearer token. */
  accessToken: string;
  /** The refresh token, when the server issued one. */
  refreshToken?: string;
  /** Expiry in milliseconds since the epoch. */
  expiresAtMs?: number;
  /** When the token was obtained, in milliseconds since the epoch. */
  obtainedAtMs?: number;
}
/** A device login waiting for the person to authorize it. */
interface DeviceLoginSession {
  /** The device code the token endpoint is polled with. */
  deviceCode: string;
  /** The PKCE verifier that goes with the device code. */
  codeVerifier: string;
  /** The code the person types on the account page. */
  userCode: string;
  /** Where to authorize. */
  verificationUri: string;
  /** Where to authorize, with the code filled in. */
  verificationUriComplete: string;
  /** When the device code stops working, in milliseconds since the epoch. */
  expiresAtMs: number;
}
/** The plugin's own settings. */
interface PluginState {
  /** The document's shape. */
  schemaVersion: number;
  /** Whether the plugin claims the daily grant on its own. */
  autoCheckin: boolean;
  /**
   * Whether the balance shows in the composer.
   *
   * A display choice rather than a setting about the account: it changes
   * nothing upstream and nothing about what the plugin does, only whether
   * the balance is drawn beside the composer. It therefore takes effect at
   * once, with no draft to save — see the note on the settings below.
   */
  showPill?: boolean;
  /**
   * Whether the composer shows the "generate a picture" entry.
   *
   * Off unless it is switched on. The entry puts a button in the tool row of
   * every composer this plugin reaches, and it is only useful to someone who
   * generates pictures from the conversation, so it is not drawn until it is
   * asked for. Like `showPill` it is a display choice: nothing upstream
   * changes, and it takes effect on the next status read.
   */
  showGenerateDock?: boolean;
  /**
   * Whether the console is registered in the sidebar.
   *
   * Shown unless it is switched off. Turning it off removes both the
   * sidebar entry and the main-panel occupant, so no empty console entry is
   * left behind. Like `showPill` this is a display choice: nothing upstream
   * changes, and it takes effect on the next status read.
   */
  showPanel?: boolean;
  /**
   * Which kind of generation the composer entry starts with.
   *
   * `image` is the default, which is what the entry did before it could
   * make videos. The choice is remembered, so the entry opens the way it was
   * left: like the display switches above it changes nothing upstream.
   */
  dockMode?: 'image' | 'video';
  /** Preferred default aspect ratio for direct image-model calls. */
  imageAspectRatio?: string;
  /** Preferred default output area (`1K`/`2K`/`4K`) for direct image-model calls. */
  imageArea?: string;
  /** The day the last claim happened, in the account's time zone. */
  lastClaimDay?: string;
  /** When the last claim happened, in milliseconds since the epoch. */
  lastClaimAtMs?: number;
  /** The points the last claim granted. */
  lastClaimPoints?: number;
  /** A device login waiting to be authorized. */
  deviceLogin?: DeviceLoginSession;
  /** A device login waiting to be authorized, adding a new account to the pool. */
  accountLogin?: DeviceLoginSession;
  /** What the last claim answered, keyed by account id. */
  claims?: Record<string, AccountClaimRecord>;
  /** Which account each request went to, and which ones are cooling down. */
  rotation?: RotationState;
}
/**
 * What the plugin remembers about the pool's per-request choice.
 *
 * Kept beside the settings rather than in the accounts file: a single-account
 * installation never creates that file, and this record must not be the thing
 * that makes one appear.
 */
interface RotationState {
  /** Cooldowns recorded per account id. */
  cooldowns?: Record<string, AccountCooldown>;
  /**
   * Consecutive credential refusals per account id.
   *
   * One refusal can be a token that was rotated between the read and the
   * request, so an extra account is only treated as signed out after two in a
   * row. A success clears the count.
   */
  strikes?: Record<string, number>;
  /** The account the most recent request was sent with, and why. */
  lastSelection?: {
    accountId: string;
    reason: string;
    atMs: number;
  };
  /** The last few choices, newest first, so a switch can be seen after the fact. */
  recent?: Array<{
    accountId: string;
    reason: string;
    atMs: number;
  }>;
}
/** What the plugin remembers about one account's last check-in. */
interface AccountClaimRecord {
  /** The day the last claim happened, in the account's time zone. */
  lastClaimDay?: string;
  /** When the last claim happened, in milliseconds since the epoch. */
  lastClaimAtMs?: number;
  /** The points the last claim granted. */
  lastClaimPoints?: number;
  /** Whether the last claim was credited, or the day was already claimed. */
  lastClaimResult?: number;
  /**
   * Whether the credit ledger showed the grant this claim promised.
   *
   * A record written before the ledger check existed carries no value here,
   * and a missing value means *not confirmed*: those records were written by
   * a claim that answered as if it had been credited, which is the very
   * answer that may lie (issue #18). Such a day is still a day to claim.
   */
  confirmed?: boolean;
  /**
   * Whether the upstream's own cycle says the day is taken.
   *
   * The cycle is the authority on whether a day is claimed — it is what the
   * person's own card shows — and it may say so before the credit ledger has
   * caught up with the points. Such a day is not claimed again, but it is
   * not confirmed either, so the ledger is asked again later.
   */
  claimed?: boolean;
  /**
   * The credit lots already in the ledger when this claim was sent.
   *
   * Kept only while the grant is unconfirmed. A later status read compares the
   * ledger with this picture, so a grant that was already there cannot be
   * mistaken for the one this claim promised.
   */
  ledgerBefore?: Record<string, number>;
}
/** One account held beside the primary one, signed in with its own credential. */
interface StoredAccount {
  /** Stable identifier chosen by the plugin; never derived from the token. */
  id: string;
  /** Optional display name; the card names an unlabelled account by its position. */
  label?: string;
  /** When the account was added, in milliseconds since the epoch. */
  addedAtMs?: number;
  /** The account's own credential. */
  credential: PluginCredential;
  /** Whether the server refused the credential, so it needs a fresh sign-in. */
  needsLogin?: boolean;
}
/** The file holding the extra accounts, and which account is selected. */
interface AccountsDocument {
  /** The document's shape. */
  schemaVersion: number;
  /** The selected account id; absent or `'default'` means the primary account. */
  activeId?: string;
  /** Every extra account. */
  accounts: StoredAccount[];
  /**
   * Whether the pool picks the account with the most credits left, once a day.
   *
   * Off unless it is switched on: a pool of one has nothing to choose
   * between, and a pool of several usually wants the account a person
   * selected to stay in charge. The choice is made once per day and then
   * behaves like a manual switch — the per-request rotation still decides
   * which account takes the next request when the chosen one is refused.
   */
  autoSelect?: boolean;
  /**
   * The day the pool last made that choice.
   *
   * The day is the account's own day, so the record and the upstream's notion
   * of a day cannot disagree by a few hours around midnight. A day that is
   * already recorded means the choice was made and must not be made again.
   */
  lastAutoSelectDay?: string;
}
/**
 * The Harness home.
 *
 * The host resolves it the same way: the `DSH_HOME` environment variable when
 * it is set, otherwise `~/.dsh`. The plugin resolves it on its own rather
 * than importing the host's helper, so it also works in a plain command line
 * where the host's packages are not installed.
 */
declare function dshHome(env?: NodeJS.ProcessEnv): string;
/** Where the plugin's credential lives. */
declare function pluginCredentialPath(env?: NodeJS.ProcessEnv): string;
/** Where the plugin's state lives. */
declare function pluginStatePath(env?: NodeJS.ProcessEnv): string;
/** Where the plugin's extra accounts live. */
declare function pluginAccountsPath(env?: NodeJS.ProcessEnv): string;
/** Parse a single credential document, refusing anything that is not one. */
declare function parsePluginCredential(document: unknown): PluginCredential | undefined;
/**
 * Read the plugin's own credential.
 *
 * A renewal whose rename kept failing leaves the rotated grant in a unique
 * temporary file beside the credential. The old refresh token has already
 * been consumed upstream, so replaying the old document would lose the
 * whole session. Adopt the newer temporary document and finish the rename
 * when the destination becomes writable again.
 */
declare function readPluginCredential(env?: NodeJS.ProcessEnv): Promise<PluginCredential | undefined>;
/** Write the plugin's own credential. */
declare function writePluginCredential(credential: PluginCredential, env?: NodeJS.ProcessEnv): Promise<void>;
/**
 * Remove the plugin's own credential, which is what signing out means.
 * A rotated grant stranded in a temporary file is still a credential and
 * must leave with it.
 */
declare function deletePluginCredential(env?: NodeJS.ProcessEnv): Promise<void>;
/** Read the extra accounts, refusing any entry that is not a whole account. */
declare function readAccountsDocument(env?: NodeJS.ProcessEnv): Promise<AccountsDocument>;
/** Write the extra accounts, readable by their owner only. */
declare function writeAccountsDocument(document: AccountsDocument, env?: NodeJS.ProcessEnv): Promise<void>;
/** Read the plugin's own state. */
declare function readPluginState(env?: NodeJS.ProcessEnv): Promise<PluginState>;
/** Write the plugin's own state. */
declare function writePluginState(state: PluginState, env?: NodeJS.ProcessEnv): Promise<void>;
//#endregion
//#region src/login.d.ts
/** The endpoint that issues device codes. */
declare const DEVICE_CODE_PATH = "/oauth2/device/code";
/** The device authorization grant type. */
declare const DEVICE_CODE_GRANT = "urn:ietf:params:oauth:grant-type:device_code";
/** How a device login is going. */
type DeviceLoginState =
/** The person has not authorized it yet. */
{
  state: 'pending';
} |
/** The authorization server asked the client to slow down. */
{
  state: 'slow-down';
} |
/** The device code expired before the person authorized it. */
{
  state: 'expired';
  message?: string;
} |
/** The person declined. */
{
  state: 'denied';
  message?: string;
} |
/** The grant arrived. */
{
  state: 'signed-in';
  credential: PluginCredential;
};
/**
 * Make a PKCE verifier and its S256 challenge.
 *
 * The verifier is 43 characters of base64url entropy, which is what RFC 7636
 * asks for, and it never leaves this process.
 */
declare function makePkce(): {
  verifier: string;
  challenge: string;
};
/**
 * Ask for a device code.
 *
 * @returns The session the person authorizes, or `undefined` when the server
 *   would not issue one.
 */
declare function startDeviceLogin(region: MinimaxRegion, fetchImpl?: typeof fetch, now?: number): Promise<DeviceLoginSession | undefined>;
/**
 * Poll for the grant.
 *
 * The authorization server answers `400` while the person has not authorized
 * yet, with `authorization_pending` in the body; that is a normal answer, not
 * an error.
 */
declare function pollDeviceLogin(session: DeviceLoginSession, region: MinimaxRegion, fetchImpl?: typeof fetch, now?: number): Promise<DeviceLoginState>;
/**
 * Exchange the stored refresh token for a fresh access token.
 *
 * The authorization server rotates the refresh token, so the new pair
 * replaces the old one wherever it is kept.
 */
interface RefreshCredentialTarget {
  /** Read the account's current stored credential (not the snapshot passed in). */
  readCurrent?: () => Promise<PluginCredential | undefined>;
  /** Persist the rotated credential while the renewal lock is still held. */
  writeNext?: (credential: PluginCredential) => Promise<void>;
  /** The lock shared by every process renewing this account. */
  lockPath?: string;
}
declare function refreshPluginCredential(credential: PluginCredential, region: MinimaxRegion, fetchImpl?: typeof fetch, now?: number, target?: RefreshCredentialTarget): Promise<PluginCredential>;
//#endregion
//#region src/signing.d.ts
/** Who the request says it comes from: the parts the app reads from its own runtime. */
interface DesktopIdentity {
  /** The install's identifier; the app keeps one per install. */
  uuid: string;
  /** The session's device id: eight digits, new per session. */
  deviceId: string;
  /** The app version, `3.1.30` and up. */
  desktopVersion: string;
  /** The interface language the app resolved. */
  lang: 'zh' | 'en';
  /** `Windows`, `macOS`, `Linux` or `unknown`. */
  osName: string;
  /** The app's embedded browser. */
  browserName: string;
  /** The device's memory in gigabytes, as the app's browser reports it. */
  deviceMemory: number;
  /** How many logical cores the machine has. */
  cpuCoreNum: number;
  /** The browser's language tag. */
  browserLanguage: string;
  /** The browser's platform tag. */
  browserPlatform: string;
  /** The screen's width in pixels. */
  screenWidth: number;
  /** The screen's height in pixels. */
  screenHeight: number;
  /**
   * The account's user id.
   *
   * The app sends the id it resolved for the signed-in account; the upstream
   * does not require it to match anything — a request that carries `0` is
   * answered for the account the bearer token belongs to — so the plugin has
   * no need to know it and does not ask.
   */
  userId?: string;
  /**
   * The one-time ticket the app carries when it has one.
   *
   * The app sends the literal `undefined` when it has none, and the digest is
   * taken over that literal, so it is spelled out here rather than left out.
   */
  opTicket?: string;
  /**
   * The token the app carries on the wire.
   *
   * The app drops it from the URL it sends, but signs the table that still
   * holds it; the literal `null` is the app's "no token" spelling.
   */
  token?: string;
}
//#endregion
//#region src/signin.d.ts
/** The claim endpoint. */
declare const SIGNIN_CLAIM_PATH = "/minimax-cloud/api/v1/signin/claim";
/** The cycle endpoint, which reports the panel. */
declare const SIGNIN_PANEL_PATH = "/minimax-cloud/api/v1/signin/status";
/** Per-day status, as the desktop app enumerates it. */
declare const SIGNIN_DAY_STATUS: {
  /** The day has not come yet. */
  readonly upcoming: 1;
  /** The day is today and can be claimed. */
  readonly claimable: 2;
  /** The day is claimed. */
  readonly claimed: 3;
  /** The day does not grant anything. */
  readonly disabled: 4;
};
/** The status of one day in the cycle. */
type SigninDayStatus = (typeof SIGNIN_DAY_STATUS)[keyof typeof SIGNIN_DAY_STATUS];
/** How many days a cycle runs. */
declare const SIGNIN_CYCLE_DAYS = 7;
/** The outcome of a claim. */
declare const SIGNIN_CLAIM_RESULT: {
  /** The grant was credited. */
  readonly credited: 1;
  /** Today was already claimed; nothing was granted. */
  readonly alreadyClaimed: 2;
};
/** The outcome of a claim. */
type SigninClaimResult = (typeof SIGNIN_CLAIM_RESULT)[keyof typeof SIGNIN_CLAIM_RESULT];
/** One day of the cycle. */
interface SigninDay {
  /** Which day of the cycle this is, 1 to 7. */
  dayNo: number;
  /** Points the day grants. */
  points: number;
  /** Extra points on top, when the day carries a bonus. */
  bonusPoints: number;
  /** The day's status. */
  status: SigninDayStatus;
  /** Whether this is today. */
  isToday: boolean;
}
/** The cycle as the server reports it. */
interface SigninPanel {
  /** Which cycle the account is in. */
  scene: number;
  /** The days of the cycle. */
  days: SigninDay[];
}
/** The result of claiming today's grant. */
interface SigninClaim {
  /** The server's identifier for the claim. */
  claimId: string;
  /** Whether the grant was credited or the day was already claimed. */
  result: SigninClaimResult;
  /** Which day of the cycle was claimed. */
  dayNo: number;
  /** Points granted. */
  points: number;
  /** Extra points granted. */
  bonusPoints: number;
  /** When the granted points expire, in milliseconds since the epoch. */
  expireAtMs: number;
  /** The cycle after the claim. */
  panel?: SigninPanel;
}
/**
 * The time zone the server should treat the request as coming from.
 *
 * The server wants an IANA name; an offset or a missing value is refused.
 * The system's own name is the right answer, since "today" should be the
 * user's today.
 */
declare function timezoneId(): string;
/**
 * Read the cycle out of a panel response.
 *
 * The server marks exactly one day as today and at most one day as claimable;
 * a panel that says otherwise is not something to act on, so it is refused
 * rather than half-believed.
 */
declare function parseSigninPanel(document: unknown): SigninPanel | undefined;
/** Read the result of a claim. */
declare function parseSigninClaim(document: unknown): SigninClaim | undefined;
/**
 * Whether the cycle the claim came back with shows today as claimed.
 *
 * A claim that says the grant was credited, next to a cycle that still shows
 * today as claimable, is two answers that contradict each other. The cycle is
 * the evidence: it is what the person's own card shows, so a claim the cycle
 * does not confirm is reported as unconfirmed rather than as a success
 * (issue #17). A claim that says "already claimed" needs no confirmation —
 * nothing was granted either way — and a claim whose answer carries no cycle
 * has nothing to contradict it.
 */
declare function claimConfirmed(claim: SigninClaim): boolean;
/**
 * Read the cycle.
 *
 * The request carries the app's signature, because the cycle is the evidence
 * a claim is checked against: an unsigned panel can be answered with a cycle
 * that looks claimed while nothing was granted.
 *
 * @returns The panel, or `undefined` when the account cannot read it.
 */
declare function fetchSigninPanel(credential: OAuthCredential, region: MinimaxRegion, fetchImpl?: typeof fetch, timezone?: string, identity?: DesktopIdentity): Promise<SigninPanel | undefined>;
/**
 * Claim today's grant.
 *
 * This is the only request in the plugin that changes something upstream. It
 * grants the day's points, which expire thirty days later.
 *
 * The request is sent the way the desktop app sends it: signed, to the
 * desktop host, with the app's parameter table and an empty body. That shape
 * is what the upstream credits — the same request without the signature is
 * answered with a claim id and points, and grants nothing (issue #18).
 *
 * The time zone is deliberately not sent: the claim is answered for the
 * account's own day, and the request that is known to be credited does not
 * carry one.
 *
 * @returns What the server answered, or `undefined` when it refused.
 */
declare function claimSignin(credential: OAuthCredential, region: MinimaxRegion, fetchImpl?: typeof fetch, _timezone?: string, identity?: DesktopIdentity): Promise<SigninClaim | undefined>;
/** The day's key in the account's own time zone, `YYYY-MM-DD`. */
declare function localDay(now?: number, timezone?: string): string;
//#endregion
//#region src/status-route.d.ts
/** Route this plugin mounts, matching its settings card. */
declare const MINIMAX_STATUS_PATH = "/plugins/dsh-connect-minimaxcode/status";
/** Route the card posts to when it wants something done rather than read. */
declare const MINIMAX_ACTION_PATH = "/plugins/dsh-connect-minimaxcode/action";
/** The daily check-in, as the card reads it. */
interface SigninStatus {
  /** Whether the cycle could be read. */
  state: 'ok' | 'unavailable';
  /** Today's day in the cycle. */
  today?: {
    /** Which day of the cycle it is, 1 to 7. */
    dayNo: number;
    /** Points the day grants. */
    points: number;
    /** The day's status, as the upstream numbers it. */
    status: number;
    /** Whether the day can be claimed. */
    claimable: boolean;
    /** Whether the day is already claimed. */
    claimed: boolean;
  };
  /** The days of the cycle. */
  days?: {
    dayNo: number;
    points: number;
    status: number;
    isToday: boolean;
  }[];
  /** Points the whole cycle is worth. */
  cyclePoints?: number;
  /** Whether the plugin claims the day's grant on its own. */
  autoCheckin: boolean;
  /** The day the last claim happened. */
  lastClaimDay?: string;
  /** When the last claim happened, in milliseconds since the epoch. */
  lastClaimAtMs?: number;
  /** Points the last claim granted. */
  lastClaimPoints?: number;
  /** Whether the last claim was credited, or the day was already claimed. */
  lastClaimResult?: number;
  /**
   * Whether the credit ledger showed the grant the last claim promised.
   *
   * Only a confirmed claim is a claim that can be reported as one: the
   * upstream's own answer may say the points were granted when they were not
   * (issue #18).
   */
  lastClaimConfirmed?: boolean;
  /** Why the cycle or the claim could not be read. */
  error?: string;
}
/** How the plugin is signed in, as the card reads it. */
interface LoginStatus {
  /** Whether the plugin has a usable credential. */
  state: 'signed-in' | 'signed-out' | 'pending';
  /** Where the credential came from. */
  source?: 'plugin' | 'desktop-app';
  /** The code to type on the account page, while a sign-in is waiting. */
  userCode?: string;
  /** Where to authorize. */
  verificationUri?: string;
  /** Where to authorize, with the code filled in. */
  verificationUriComplete?: string;
  /** When the device code stops working, in milliseconds since the epoch. */
  expiresAtMs?: number;
}
/** One account in the pool, as the card reads it. */
interface AccountStatus {
  /** `'default'` for the primary account, or the extra account's id. */
  id: string;
  /** Optional display name; the card names an unlabelled account by its position. */
  label?: string;
  /** Whether this is the account requests are sent with. */
  active: boolean;
  /** Where this account's credential came from. */
  source: 'plugin' | 'desktop-app' | 'none';
  /** Whether the server refused the credential, so a fresh sign-in is needed. */
  needsLogin?: boolean;
  /** When the account may be used again, while it is cooling down. */
  cooldownUntilMs?: number;
  /** What kind of refusal put the account into its cooldown. */
  cooldownReason?: string;
  /** Whether the account currently holds a usable credential. */
  state: 'signed-in' | 'expired' | 'signed-out';
  /** Whole days until expiry, when known. */
  daysRemaining?: number;
  /** When the credential expires, in milliseconds since the epoch. */
  expiresAtMs?: number;
  /** Traffic-light state for the expiry warning. */
  expiry?: 'healthy' | 'expiring' | 'expired';
  /** What this account's check-in looks like right now. */
  signin?: {
    /** Whether today can be claimed for this account. */
    claimableToday?: boolean;
    /** Whether today is already claimed for this account. */
    claimedToday?: boolean;
    /** The day the last claim happened. */
    lastClaimDay?: string;
    /** When the last claim happened, in milliseconds since the epoch. */
    lastClaimAtMs?: number;
    /** The points the last claim granted. */
    lastClaimPoints?: number;
    /** Whether the last claim was credited, or the day was already claimed. */
    lastClaimResult?: number;
    /** Whether the credit ledger showed the grant the last claim promised. */
    lastClaimConfirmed?: boolean;
    /** Why this account's check-in could not be read or claimed. */
    error?: string;
  };
  /** Why this account cannot be used, when it cannot. */
  error?: string;
}
/**
 * Which account the pool sent the last requests with.
 *
 * Present only once the pool has made a choice, so a single-account
 * installation never sees the field at all.
 */
interface RotationStatus {
  /** The account the most recent request used, and why. */
  lastSelection?: {
    accountId: string;
    reason: string;
    atMs: number;
  };
  /** The last few choices, newest first. */
  recent?: Array<{
    accountId: string;
    reason: string;
    atMs: number;
  }>;
}
/** The account's credit balance, as the desktop app shows it. */
interface CreditStatus {
  /** Whether the balance could be read. */
  state: 'ok' | 'unavailable' | 'expired' | 'signed-out';
  /** Remaining credits, free plus purchased. */
  total?: number;
  /** Remaining purchased credits. */
  purchased?: number;
  /** Remaining free (granted) credits. */
  free?: number;
  /** Credits consumed between the two last reads. */
  consumed?: number;
  /** When the balance was read, in milliseconds since the epoch. */
  updatedAtMs?: number;
  /** Why the balance could not be read. */
  error?: string;
  /** Credits that expire within the next week. */
  expiring?: number;
  /** How many grants that is. */
  expiringLots?: number;
  /** Credits that expire within the next month. */
  expiringSoon?: number;
  /** When the next grant with credits left expires. */
  nextExpiryAtMs?: number;
  /** The next grants with credits left, soonest first. */
  upcoming?: {
    amount: number;
    expireAtMs: number;
  }[];
  /** When the ledger was read, in milliseconds since the epoch. */
  ledgerAtMs?: number;
  /** Why the ledger could not be read. */
  ledgerError?: string;
}
/** What the plugin's own requests have used. */
interface UsageStatus {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  reasoningTokens: number;
  /** Equivalent amount of everything this host spent, in 元. */
  estimatedCny: number;
  /** The equivalent amount of the last request, in 元. */
  lastCny?: number;
  /** The model of the last request. */
  lastModel?: string;
  /** How many requests were measured. */
  requests: number;
}
/**
 * The facts a report needs, gathered in one place.
 *
 * The point of this section is that it can be copied as a whole into a
 * report: every line is a fact about this installation, and nothing here
 * changes any setting — there is no control on it, by design.
 */
interface DiagnosticsStatus {
  /** This plugin's own version. */
  pluginVersion?: string;
  /** The region this plugin talks to. */
  region?: string;
  /** The upstream hosts this plugin uses. */
  hosts?: string[];
  /** How the plugin is signed in. */
  authSource?: string;
  /** Where the model catalog came from. */
  catalogSource?: string;
  /** The most recent upstream failure, in its own words. */
  lastUpstreamError?: string;
  /** What the host offered the card, one entry per piece. */
  capability?: Record<string, string>;
}
/** The plan the account subscribes to, as the card reads it. */
interface PlanStatus {
  /** Whether the account holds a plan. */
  active: boolean;
  /** The tier's name, as the upstream spells it ("Go"). */
  tier?: string;
  /** When the plan ends, in milliseconds since the epoch. */
  expiresAtMs?: number;
  /** The upstream's numeric kind of plan. */
  planType?: number;
  /** Whether the plan renews by itself. */
  willRenewal?: boolean;
  /** Whether the account may move to another plan. */
  canUpgrade?: boolean;
  /** The plan the account would move to, when upstream names one. */
  nextPlanName?: string;
  /** What an upgrade would be, in the upstream's own words. */
  upgradeAction?: string;
  /** Whether the account is a pro builder. */
  isProBuilder?: boolean;
  /** Whether the account has moved onto the credit pool. */
  migratedToOp?: boolean;
  /** The upstream's identifier for the plan combination held. */
  comboId?: string;
  /** Credits granted but not yet usable. */
  pendingCredit?: number;
  /** The daily login gift the account has left to claim. */
  dailyGiftCredit?: number;
}
/**
 * One model as the card reads it.
 *
 * The first three fields are what the picker has always shown. The rest are
 * what the upstream catalog now says about each model: which one it
 * recommends, which reasoning levels it serves, and how many attachments it
 * takes.
 */
interface ModelStatus {
  id: string;
  name: string;
  contextWindow: number;
  /** Whether upstream marks this model as the one it recommends. */
  recommended?: boolean;
  /** The reasoning effort levels upstream declares for this model. */
  effortLevels?: string[];
  /** How many attachments one request may carry. */
  maxAttachments?: number;
  /** How many images one request may carry, when upstream declares a ceiling. */
  maxImages?: number;
  /** Upstream's own thinking mode, when it names one this plugin knows. */
  thinkingMode?: 'switchable' | 'forced_on' | 'forced_off' | 'hidden';
  /** Whether reasoning is on by default, when upstream says so. */
  thinkingDefault?: boolean;
  /** Upstream's own free-text hint for the model. */
  hint?: string;
  /** Upstream's own reasoning-summary setting, reported rather than applied. */
  reasoningSummary?: string;
  /** The upstream's own access state for this model, when it says. */
  accessState?: string;
}
/**
 * A limited-time activity the account can take part in.
 *
 * Upstream publishes it beside the plan; it is worth showing because it
 * changes what a request costs.
 */
interface ActivityStatus {
  /** The upstream's own headline. */
  subtitle: string;
  /** The upstream's own explanation. */
  tooltip?: string;
}
/**
 * How the account wants its allowance and its credits spent.
 *
 * Both flags are the upstream's own settings, read from the same document the
 * plan key comes from. They are reported rather than decided here: the plugin
 * shows the position the account holds and offers to change it, and the
 * upstream is what actually meters a request.
 */
interface PreferenceStatus {
  /** Whether credits may be spent once a plan window is exhausted. */
  fallbackEnabled?: boolean;
  /** Whether the picture and video endpoints spend paid credits first. */
  creditFirstForHighCost?: boolean;
  /** When these were last read, in milliseconds since the epoch. */
  updatedAtMs?: number;
  /** Why they could not be read, when they could not. */
  error?: string;
}
/**
 * A reset card the account holds.
 *
 * A reset card is what lets an account whose window is spent start a fresh
 * one, so the deadline is the fact worth showing: a card that is about to
 * expire is worth using, and a card that already expired is not worth
 * counting at all.
 */
interface ResetCardStatus {
  /** How many cards the account holds. */
  count: number;
  /** The cards themselves, soonest expiry first. */
  cards: {
    /** The card's own identifier. */
    id: string;
    /** The upstream's own label for the card, when it sends one. */
    label?: string;
    /**
     * What issued the card, in the upstream's own code.
     *
     * It travels only when the upstream wrapped its label in a JSON object;
     * the card reads it as a word, so a code it cannot name is left out.
     */
    trigger?: string;
    /** Where the card came from, e.g. `mcode_signin`. */
    sourceType?: string;
    /** When the card stops being usable, in milliseconds since the epoch. */
    expiresAtMs: number;
    /**
     * The handle the spend call needs beside the source type.
     *
     * A card is named upstream by the pair (`source_type`, `out_biz_no`). A
     * card listed without one can still be shown, but it cannot be spent, so
     * the card leaves the offer off rather than failing when pressed.
     */
    outBizNo?: string;
  }[];
}
/** The plan's two rolling usage windows, as the card reads them. */
interface RateLimitStatus {
  /** Whether the windows could be read. */
  state: 'ok' | 'unavailable' | 'expired' | 'signed-out';
  /** The short window (five hours on the plans seen so far). */
  interval?: {
    usedPercent: number;
    startAtMs: number;
    resetAtMs: number;
  };
  /** The weekly window. */
  weekly?: {
    usedPercent: number;
    startAtMs: number;
    resetAtMs: number;
  };
  /** When the windows were read, in milliseconds since the epoch. */
  updatedAtMs?: number;
  /** Why the plan has no windows, when the upstream said so plainly. */
  reason?: 'no-subscription';
  /** Why the windows could not be read. */
  error?: string;
}
/**
 * The account's usage profile, as the upstream summarizes it.
 *
 * This is the account's own history — how long it has been used, how much it
 * has consumed, how it ranks — and it is a different thing from the usage
 * this host has made, which the card reports separately.
 */
interface UsageProfileStatus {
  /** Whether the profile could be read. */
  state: 'ok' | 'unavailable';
  /** Days the summary window covers. */
  totalDays?: number;
  /** Days in the window that saw any usage. */
  activeDays?: number;
  /** Consecutive days of use up to today. */
  consecutiveDays?: number;
  /** Tokens consumed in the window, in the upstream's own wording. */
  totalTokenConsumed?: string;
  /** Where the account sits among other users, in percent. */
  rankingPercent?: number;
  /** The busiest day in the window. */
  mostActiveDay?: {
    date?: string;
    tokenCount?: string;
  };
  /**
   * The window's daily token usage, dated.
   *
   * The heatmap draws from this: every day that saw usage, with the day it
   * belongs to, so a square can be placed on a calendar and read against the
   * account's own history.
   */
  dailyUsage?: {
    /** The first day the window covers, as `YYYY-MM-DD`. */
    from: string;
    /** The last day the window covers, as `YYYY-MM-DD`. */
    to: string;
    /** The days that saw usage, oldest first. */
    days: {
      date: string;
      tokens: number;
      /** The day's tokens that came out of the cache. */
      cacheTokens?: number;
      /** The day's tokens that were read as fresh input. */
      freshTokens?: number;
      /** The day's tokens that were written as output. */
      outputTokens?: number;
    }[];
  };
  /**
   * The window's tokens, per model, largest first.
   *
   * The upstream splits every day by model but never sums the window, so the
   * totals are added up here: which model the account actually spends its
   * tokens on, and how much of that came from the cache.
   */
  models?: {
    /** The model's own name, as the upstream writes it. */
    model: string;
    /** The tokens this model spent over the window. */
    tokens: number;
    /** The share of the window's tokens this model spent, in percent. */
    sharePercent: number;
    /** The share of this model's tokens that came from the cache, in percent. */
    cacheHitPercent?: number;
  }[];
  /** The window's cache hit rate, in percent. */
  cacheHitPercent?: number;
  /** When the upstream last refreshed the summary. */
  updatedAt?: string;
  /** Why the profile could not be read. */
  error?: string;
}
/** The choices the generation endpoints offer, as the card needs them. */
interface GenerationOptions {
  /** The image models that can be asked for. */
  imageModels: string[];
  /** The aspect ratios an image can be made in. */
  imageAspectRatios: string[];
  /** The output areas an image can be made at. */
  imageAreas: string[];
  /** The video models that can be asked for. */
  videoModels: string[];
  /** The lengths a video can be, in seconds. */
  videoDurations: number[];
  /** The output resolutions a video can be made at. */
  videoResolutions: string[];
  /** The aspect ratios a video can be made in. */
  videoRatios: string[];
  /**
   * What each video model accepts, keyed by model id.
   *
   * The models do not accept the same choices, and the plan decides which
   * models an account may use at all; the card needs the per-model table so
   * a selection it offers is one the endpoint will take.
   */
  videoModelOptions?: Record<string, {
    durations: number[];
    resolutions: string[];
    ratios: string[];
  }>;
}
/** What the card renders. */
interface StatusDocument {
  state: 'signed-in' | 'signed-out' | 'expired';
  /** Human-readable next step, present when not signed in. */
  hint?: string;
  /** Whole days until expiry; absent when unknown. */
  daysRemaining?: number;
  /** Traffic-light state for the expiry warning. */
  expiry?: 'healthy' | 'expiring' | 'expired';
  region?: string;
  /** Provenance of the model list. */
  catalogSource?: 'live' | 'fallback';
  catalogError?: string;
  models?: ModelStatus[];
  /** Whether a catalog refresh is in flight. */
  refreshing?: boolean;
  /** The account's credit balance, when it could be read. */
  credits?: CreditStatus;
  /** The plan's rolling usage windows, when they could be read. */
  rateLimit?: RateLimitStatus;
  /** What this host's requests have used. */
  usage?: UsageStatus;
  /** The daily check-in, when it could be read. */
  signin?: SigninStatus;
  /** How the plugin is signed in. */
  login?: LoginStatus;
  /** Every account in the pool, primary first. */
  accounts?: AccountStatus[];
  /** Whether the pool moves itself onto the account with the most credits each day. */
  autoSelect?: boolean;
  /** A device login waiting to add an account, while one is waiting. */
  accountLogin?: LoginStatus;
  /** Which account the pool sent the last requests with. */
  rotation?: RotationStatus;
  /** The account's usage profile, when it could be read. */
  usageProfile?: UsageProfileStatus;
  /** The plan the account subscribes to, when there is one. */
  plan?: PlanStatus;
  /** The limited-time activity the account can take part in, when there is one. */
  activity?: ActivityStatus;
  /** How the account wants its allowance and its credits spent, when known. */
  preferences?: PreferenceStatus;
  /** The reset cards the account holds, when it holds any. */
  resetCards?: ResetCardStatus;
  /** Why the reset cards could not be read, when they could not. */
  resetCardsError?: string;
  /** The facts a report needs, gathered in one place. */
  diagnostics?: DiagnosticsStatus;
  /** Whether the balance is drawn beside the composer. */
  showPill?: boolean;
  /** Whether the composer shows the "generate a picture" entry. */
  showGenerateDock?: boolean;
  /** Whether the console is registered in the sidebar. */
  showPanel?: boolean;
  /** Which kind of generation the composer entry starts with. */
  dockMode?: 'image' | 'video';
  /** Active default options for direct H3 image-model calls in the model picker. */
  imageDefaults?: {
    aspectRatio: string;
    area: string;
  };
  /** The choices the generation endpoints offer. */
  generation?: GenerationOptions;
  /** What the host offered the card the last time it looked. */
  capability?: {
    /** When the card reported it. */
    at: number;
    /** One entry per piece the card looked for. */
    findings: Record<string, string>;
  };
}
/** Inputs the document is derived from. */
interface StatusDeps {
  auth: {
    state: 'signed-in' | 'signed-out' | 'expired';
    daysRemaining?: number;
    expiry?: 'healthy' | 'expiring' | 'expired';
    reason?: string;
  };
  region: string;
  catalogSource: 'live' | 'fallback';
  catalogError?: string;
  models: ModelStatus[];
  refreshing: boolean;
  /** The account's credit balance, when the account API could be reached. */
  credits?: CreditStatus;
  /** The plan's rolling usage windows, when the open platform could be reached. */
  rateLimit?: RateLimitStatus;
  /** What this host's requests have used. */
  usage?: UsageStatus;
  /** The daily check-in, when the account API could be reached. */
  signin?: SigninStatus;
  /** How the plugin is signed in. */
  login?: LoginStatus;
  /** Every account in the pool, primary first. */
  accounts?: AccountStatus[];
  /** Whether the pool moves itself onto the account with the most credits each day. */
  autoSelect?: boolean;
  /** A device login waiting to add an account, while one is waiting. */
  accountLogin?: LoginStatus;
  /** Which account the pool sent the last requests with. */
  rotation?: RotationStatus;
  /** The account's usage profile, when the account API could be reached. */
  usageProfile?: UsageProfileStatus;
  /** The plan the account subscribes to, when there is one. */
  plan?: PlanStatus;
  /** The limited-time activity the account can take part in, when there is one. */
  activity?: ActivityStatus;
  /** How the account wants its allowance and its credits spent, when known. */
  preferences?: PreferenceStatus;
  /** The reset cards the account holds, when it holds any. */
  resetCards?: ResetCardStatus;
  /** Why the reset cards could not be read, when they could not. */
  resetCardsError?: string;
  /** The facts a report needs, gathered in one place. */
  diagnostics?: DiagnosticsStatus;
  /** Whether the balance is drawn beside the composer. */
  showPill?: boolean;
  /** Whether the composer shows the "generate a picture" entry. */
  showGenerateDock?: boolean;
  /** Whether the console is registered in the sidebar. */
  showPanel?: boolean;
  /** Which kind of generation the composer entry starts with. */
  dockMode?: 'image' | 'video';
  /** Active default options for direct H3 image-model calls in the model picker. */
  imageDefaults?: {
    aspectRatio: string;
    area: string;
  };
  /** The choices the generation endpoints offer. */
  generation?: GenerationOptions;
  /** What the host offered the card the last time it looked. */
  capability?: {
    /** When the card reported it. */
    at: number;
    /** One entry per piece the card looked for. */
    findings: Record<string, string>;
  };
}
/**
 * Build the card's status document.
 *
 * The three non-signed-in states carry different remedies, and the difference
 * is the whole point of the card: a user who has never installed the app needs
 * a different next step than one whose token simply aged out.
 */
declare function statusDocument(deps: StatusDeps): StatusDocument;
//#endregion
//#region src/generation.d.ts
/**
 * The image models the plugin offers.
 *
 * The gateway's `image_synthesize` takes no model: the server picks the
 * model. These identifiers are kept because the image-model bridge and saved
 * preferences name them; both route to the same server-chosen model (the
 * desktop app's own UI list now names only `MiniMax-H3-Image`).
 */
declare const IMAGE_MODELS: readonly ["MiniMax-H3-Image", "MiniMax-H3-Image-Highspeed"];
/** One generated image, as the gateway reports it. */
interface GeneratedImage {
  /** Where the image is, on a link that expires. */
  url?: string;
  /** The image's bytes, when they were supplied inline. */
  bytes?: Uint8Array;
  /** The media type of the bytes. */
  mediaType?: string;
  /** The slot file the gateway wrote the picture to. */
  outputFile?: string;
  /** The size the image was produced at, when known ("宽x高"). */
  size?: string;
  /** The served prompt, when a server-side enhancement reported one. */
  revisedPrompt?: string;
}
/** What one image request produced. */
interface ImageGenerationResult {
  /** The images that succeeded, in the order the gateway returned them. */
  images: GeneratedImage[];
  /** How many succeeded, as the gateway counted them. */
  generatedImages?: number;
  /** Slots that failed, with the gateway's own words. */
  failures?: {
    outputFile?: string;
    code?: string;
    message?: string;
  }[];
  /** Total tokens the generation used, when the gateway reports them. */
  totalTokens?: number;
  /** The gateway's own request id, when it reports one. */
  requestId?: string;
}
//#endregion
//#region src/image-model.d.ts
/** Canonical metadata for each MiniMax H3 image generation model. */
interface ImageModelSpec {
  readonly id: (typeof IMAGE_MODELS)[number];
  readonly name: string;
  readonly description: string;
}
declare const IMAGE_MODEL_SPECS: readonly ImageModelSpec[];
declare const DEFAULT_IMAGE_ASPECT_RATIO = "auto";
declare const DEFAULT_IMAGE_AREA = "1K";
/** Local directory name under `dshHome()` for persisted generated images. */
declare const MINIMAX_IMAGES_DIRNAME = "minimax-images";
/** Resolve a model id to one of the canonical H3 image model ids, if it matches. */
declare function resolveCanonicalImageModelId(model: string | undefined): ImageModelSpec['id'] | undefined;
/** Whether `model` targets one of the MiniMax H3 image generation models. */
declare function isImageGenerationModel(model: string | undefined): boolean;
/** Model descriptors advertised in DSH's model picker. */
declare function listImageModels(provider: string): LlmModelInfo[];
/** Resolved metadata for one exact image model route (non-reasoning). */
declare function resolveImageModelInfo(provider: string, model: string): LlmResolvedModelInfo;
/** Remove framework-injected XML blocks that may ride inside a user message. */
declare function stripInjectedBlocks(text: string): string;
/**
 * Detect host auxiliary requests (session title generation, compaction) so
 * selecting an image model for a new session never spends image quota on a
 * title call.
 */
declare function detectAuxiliaryPurpose(options: GenerateOptions<string>): 'session-title' | 'compaction' | undefined;
/**
 * Extract the real user prompt from a DSH conversation transcript.
 *
 * Prefers messages explicitly tagged `source.kind === 'user'`, which excludes
 * anything another producer attached (`model`, `tool`, `system-prompt`).
 * Falls back to content heuristics when a caller constructs messages without
 * `source`, which a one-shot `RequestUserInput` does by definition.
 */
declare function extractImagePrompt(messages: readonly RequestMessage[] | undefined): string;
/** Parsed prompt plus effective image generation parameters. */
interface ParsedImageRequest {
  prompt: string;
  aspectRatio: string;
  area: string;
  count: number;
}
/** Validate an aspect ratio against MiniMax H3's supported list. */
declare function normalizeAspectRatio(value: unknown): string | undefined;
/** Validate an output area (`1K` / `2K` / `4K`) against MiniMax H3's list. */
declare function normalizeImageArea(value: unknown): string | undefined;
/**
 * Parse optional inline directives (`--ar 16:9`, `--2k`, `--area 4K`, `--n 2`)
 * out of a user's prompt while keeping defaults from the composer pill.
 */
declare function parseImagePromptDirectives(rawPrompt: string, defaults?: {
  aspectRatio?: string;
  area?: string;
}): ParsedImageRequest;
/** Build a short text reply for auxiliary host requests without generating images. */
declare function buildAuxiliaryReply(purpose: 'session-title' | 'compaction', options: GenerateOptions<string>): string;
/** Persist generated image bytes under `~/.dsh/minimax-images/`. */
declare function saveImageToLocalDir(bytes: Uint8Array, mediaType: string, index: number, options?: {
  dir?: string;
  now?: Date;
  env?: NodeJS.ProcessEnv;
}): Promise<string>;
/** One materialized generated image ready for Markdown output. */
interface MaterializedImage {
  /** Local file path on disk, when saving succeeded. */
  localPath?: string;
  /** Fallback remote URL, when local save failed. */
  url?: string;
  size?: string;
  revisedPrompt?: string;
}
/** Format generated images and metadata into Markdown rendered by DSH chat. */
declare function formatImageResponseMarkdown(params: {
  model: string;
  aspectRatio: string;
  area: string;
  images: readonly MaterializedImage[];
  totalTokens?: number;
}): string;
/** One completed image generation handled by the plugin host layer. */
interface ImageModelRunResult {
  images: MaterializedImage[];
  totalTokens?: number;
  requestId?: string;
}
/** Host callback invoked when an image model is called from the model picker. */
type ImageModelExecutor = (request: {
  model: ImageModelSpec['id'];
  prompt: string;
  aspectRatio: string;
  area: string;
  count: number;
  signal?: AbortSignal;
}) => Promise<ImageModelRunResult>;
/** Options for streaming an image generation call through `LlmAdapter`. */
interface ImageStreamBridgeOptions {
  /** Read current default aspect ratio and output area. */
  getDefaults: () => {
    aspectRatio: string;
    area: string;
  };
  /** Execute the actual MiniMax H3 image generation and persistence. */
  execute: ImageModelExecutor;
}
/**
 * Helper to turn raw `generateImages` output into persisted local files plus
 * optional DSH attachment copies.
 */
declare function materializeGeneratedImages(result: ImageGenerationResult, deps: {
  download: (url: string) => Promise<{
    bytes: Uint8Array;
    mediaType: string;
  }>;
  saveAttachment?: (bytes: Uint8Array, mediaType: string) => Promise<unknown>;
  saveLocal?: (bytes: Uint8Array, mediaType: string, index: number) => Promise<string>;
}): Promise<ImageModelRunResult>;
/** Stream one model-picker request targeted at a MiniMax H3 image model. */
declare function streamImageModelCall(options: GenerateOptions<string>, bridge: ImageStreamBridgeOptions): AsyncIterable<StreamChunk>;
//#endregion
//#region src/adapter.d.ts
/** How long a silent stream may last before the transport gives up. */
declare const MINIMAX_STREAM_IDLE_TIMEOUT_MS: number;
/** Options for building the provider. */
interface AdapterOptions {
  catalog: MinimaxCatalog;
  /** Region whose gateway the models are served from. */
  region: () => MinimaxRegion;
  /** Live token, read fresh per call so a re-login takes effect at once. */
  resolveApiKey: () => Promise<string | undefined>;
  /**
   * Live token for the `Authorization` header, read synchronously because the
   * model descriptors that carry it are built inside `getModels()`.
   */
  bearerToken: () => string | undefined;
  /**
   * Called with the usage the gateway reported for a finished request.
   *
   * The counters come from the upstream response, not from an estimate of the
   * transcript, so what is reported is what was actually billed.
   */
  onUsage?: (model: string, usage: ModelUsage) => void;
  /**
   * Resolve the host's durable attachment service at request time.
   *
   * Required for image input: without it the pi-ai adapter rejects any message
   * carrying an image with `UNSUPPORTED_CONTENT`, because it cannot turn a
   * durable reference into request bytes. Optional here only so a host that
   * provides no such service can still load this plugin and serve text.
   */
  resolveAttachments?: PiAiAdapterOptions['resolveAttachments'];
  /** Bridge one attachment into the current tool execution world. */
  resolveImageAccess?: PiAiAdapterOptions['resolveImageAccess'];
  /**
   * Optional direct image-generation bridge. When supplied, H3 image models
   * are advertised in DSH's model picker and intercepted before reaching the
   * text chat gateway.
   */
  imageGeneration?: ImageStreamBridgeOptions;
  /**
   * Called before a call is prepared, so the caller can choose the account
   * for it. The token the model descriptor carries is read right after this
   * returns, so the choice made here is the one the request is sent with.
   */
  beforeCall?: () => Promise<void>;
  /** The account `beforeCall` last selected, for the outcome below. */
  currentAccountId?: () => string | undefined;
  /**
   * Called when a call's stream ends.
   *
   * `ok` means the stream ran to completion, so a cooldown recorded for this
   * account no longer applies. A failure carries the message and status the
   * transport reported, which is what decides how long to skip the account.
   */
  onCallOutcome?: (accountId: string, outcome: CallOutcome) => void;
}
/** What a call's stream ended with, as the pool needs to know it. */
type CallOutcome = {
  ok: true;
} | {
  ok: false;
  message: string;
  status?: number;
};
/** What {@link createMinimaxCodeAdapter} hands back. */
interface AdapterBundle {
  /**
   * The adapter the host registers.
   *
   * It is the pi-ai adapter itself, or a wrapper around it that copies the
   * usage counters out of the stream.
   */
  adapter: LlmAdapter;
  /** Drop cached profiles so the next pick rebuilds them. */
  invalidate: () => void;
}
/**
 * Build the DSH adapter that serves the catalog.
 *
 * The model list is rebuilt on demand rather than snapshotted, which is what
 * lets a refresh upstream appear without restarting the host.
 *
 * @param options - Catalog, region and token resolution.
 * @returns The adapter plus a way to drop its cached profiles.
 */
declare function createMinimaxCodeAdapter(options: AdapterOptions): AdapterBundle;
//#endregion
//#region src/index.d.ts
declare const name = "dsh-connect-minimaxcode";
/** Services this plugin needs before it can serve anything. */
declare const inject: string[];
/**
 * What a profile may configure about this plugin.
 *
 * Read from the loader's own config — the `config:` block a profile's
 * `cordis.patch.yml` attaches to this plugin's entry — rather than from the
 * plugin's state file, which is written by the card and never read back at
 * start.
 */
interface MinimaxCodeConfig {
  /** Offer the advisor tool while signed in. Off unless set. */
  advisor?: boolean;
  /** Model the advisor consults; defaults to `MiniMax-M4`. */
  advisorModel?: string;
  /** Reasoning effort the advisor runs at, as the catalog spells it; defaults to `high`. */
  advisorEffort?: string;
}
/**
 * Compose the plugin.
 *
 * The credential is re-read on every request rather than cached at start: the
 * desktop app refreshes its token independently, and a long-lived host would
 * otherwise pin an expired one for the rest of the process.
 *
 * @param ctx - Service container.
 * @param config - what the profile configured; every field is optional.
 */
declare function apply(ctx: Context, config?: MinimaxCodeConfig): void;
//#endregion
export { type AccountClaimRecord, type AccountsDocument, type AuthState, type CatalogModel, type CatalogSource, type Credential, type CreditSummary, DEFAULT_ACCOUNT_ID, DEFAULT_IMAGE_AREA, DEFAULT_IMAGE_ASPECT_RATIO, DEVICE_CODE_GRANT, DEVICE_CODE_PATH, type DesktopAuthState, type DeviceLoginState, EMPTY_USAGE, FALLBACK_MODELS, IMAGE_MODEL_SPECS, MEMBERSHIP_PATH, MINIMAXCODE_PROVIDER_ID, MINIMAX_ACTION_PATH, MINIMAX_AUTH_FILENAME, MINIMAX_DATA_DIR, MINIMAX_GATEWAYS, MINIMAX_IMAGES_DIRNAME, MINIMAX_OAUTH_CLIENT_ID, MINIMAX_REGIONS, MINIMAX_STATUS_PATH, MINIMAX_STREAM_IDLE_TIMEOUT_MS, MODEL_PRICES, MinimaxCatalog, MinimaxCodeConfig, MinimaxCredits, type MinimaxRegion, type ModelUsage, type OAuthCredential, type OAuthState, PLUGIN_ACCOUNTS_FILENAME, PLUGIN_CREDENTIAL_FILENAME, PLUGIN_STATE_FILENAME, type PlanSummary, type PluginCredential, type PluginState, REMAINS_PERCENT_PATH, RESET_CARD_LIST_PATH, type RateLimitWindows, type ResetCard, SIGNIN_CLAIM_PATH, SIGNIN_CLAIM_RESULT, SIGNIN_CYCLE_DAYS, SIGNIN_DAY_STATUS, SIGNIN_PANEL_PATH, type SigninClaim, type SigninDay, type SigninPanel, type StatusDocument, type StoredAccount, type TokenClaims, UsageMeter, apply, authPath, bearerToken, buildAuxiliaryReply, catalogUrl, chatBaseUrl, claimConfirmed, claimSignin, createMinimaxCodeAdapter, dataDir, daysRemaining, decodeClaims, deletePluginCredential, detectAuxiliaryPurpose, dshHome, ensureOAuthCredential, estimateCny, expiresInMs, expiryLevel, extractImagePrompt, fetchCreditSummary, fetchMembershipDocument, fetchRateLimitWindows, fetchResetCards, fetchSigninPanel, formatImageResponseMarkdown, inject, isImageGenerationModel, listImageModels, localDay, makePkce, materializeGeneratedImages, name, normalizeAspectRatio, normalizeImageArea, parseAuthDocument, parseCatalog, parseCreditSummary, parseImagePromptDirectives, parseOAuthDocument, parsePlanSummary, parsePluginCredential, parseRateLimitWindows, parseResetCards, parseSigninClaim, parseSigninPanel, pluginAccountsPath, pluginCredentialPath, pluginStatePath, pollDeviceLogin, priceFor, readAccountsDocument, readCredential, readDesktopAuthState, readOAuthCredential, readPluginCredential, readPluginState, refreshPluginCredential, resolveCanonicalImageModelId, resolveImageModelInfo, saveImageToLocalDir, startDeviceLogin, statusDocument, streamImageModelCall, stripInjectedBlocks, timezoneId, writeAccountsDocument, writePluginCredential, writePluginState };
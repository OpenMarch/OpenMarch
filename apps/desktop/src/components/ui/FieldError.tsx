/** Ties an input to its {@link FieldError} while there's something wrong with it */
export const errorProps = (id: string, message: string) =>
    message ? { "aria-invalid": true, "aria-describedby": id } : {};

/** What's wrong with the {@link FormField} above it, which keeps the form's button disabled */
const FieldError = ({ id, message }: { id: string; message: string }) =>
    message && (
        <p
            id={id}
            role="alert"
            className="text-sub text-red -mt-8 px-12 text-right"
        >
            {message}
        </p>
    );

export default FieldError;

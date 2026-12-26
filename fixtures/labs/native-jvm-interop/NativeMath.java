package interop;

public final class NativeMath {
    public native void initialize();
    public native int add(int a, int b);
    public native String greet(String name);
    public native boolean invert(boolean value);
    public native int roundTrip(int value);

    public static int twice(int value) {
        if (value == 12345) throw new IllegalArgumentException("callback sentinel");
        return value * 2;
    }

    public static void main(String[] args) {
        System.load(args[0]);
        NativeMath nativeMath = new NativeMath();
        nativeMath.initialize();
        require(nativeMath.add(-19, 7) == -12, "signed integer");
        require(nativeMath.add(Integer.MIN_VALUE, 0) == Integer.MIN_VALUE, "int minimum");
        require(nativeMath.greet("JVM").equals("Hello JVM"), "ASCII string");
        if (args.length > 1 && args[1].equals("--probe-boolean")) {
            boolean fromFalse = nativeMath.invert(false);
            boolean fromTrue = nativeMath.invert(true);
            require(fromFalse && !fromTrue,
                "boolean: invert(false)=" + fromFalse + ", invert(true)=" + fromTrue);
        }
        for (int i = 0; i < 1000; i++) {
            require(nativeMath.roundTrip(-21) == -42, "outbound JNI");
        }
        try {
            nativeMath.roundTrip(12345);
            throw new AssertionError("missing JVM exception");
        } catch (IllegalArgumentException expected) {
            require(expected.getMessage().equals("callback sentinel"), "exception identity");
        }
        require(nativeMath.roundTrip(21) == 42, "recovery after exception");
        System.out.println("NATIVE_JVM_INTEROP_OK");
    }

    private static void require(boolean condition, String label) {
        if (!condition) throw new AssertionError(label);
    }
}
